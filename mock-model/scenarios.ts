import fs from 'node:fs';
import { z } from 'zod';
import type { Outcome } from './model-access';
import { completionError } from './model-access';
import type { ModelReplies, ModelReply } from './model-replies';

/** The seven failures a scenario can arm at a call key. */
const FAILURES = [
  'SERVER_ERROR',
  'RATE_LIMIT',
  'SLOW_REPLY',
  'INPUT_FILTER',
  'OUTPUT_FILTER',
  'MALFORMED_REPLY',
  'FIGURE_IN_TOOL_CALL',
] as const;

export type FailureKind = (typeof FAILURES)[number];

/** One failure armed at a call key `CONSUMER/step/call`. */
export interface ArmedFailure {
  key: string;
  failure: FailureKind;
  delayMs?: number;
  addInput?: Record<string, unknown>;
}

/** The armed failures of the scenario named at start, by call key; empty when no scenario is named. */
export type ArmedFailures = ReadonlyMap<string, ArmedFailure>;

/** The completion body the mock sends for a stored reply, in the shape of the completion API. */
export interface CompletionToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface CompletionMessage {
  role: 'assistant';
  content: string;
  tool_calls?: CompletionToolCall[];
}

export interface CompletionResult {
  id: string;
  object: 'chat.completion';
  created: number;
  model: unknown;
  choices: { index: number; message: CompletionMessage; finish_reason: string }[];
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

export interface CompletionBody {
  request_id: string;
  intermediate_results: { llm: CompletionResult };
  final_result: CompletionResult;
}

/** The answer of an armed key: what is sent, and the delay to wait first (`undefined`: the key's own delay). */
export interface ArmedAnswer {
  outcome: Outcome;
  delayMs?: number;
}

const KEY_PATTERN = /^[A-Z_]+\/\d+\/\d+$/;
const CALL_TIMEOUT_MS = 15000;
const MAX_SLOW_REPLY_MS = 20000;
const POSTING_TOOL = 'requestPosting';

/** The file is read loosely, so that each problem can be named in plain words below. */
const scenariosFileSchema = z.object({
  note: z.string(),
  scenarios: z.record(
    z.string().min(1),
    z.array(
      z.object({
        key: z.string(),
        failure: z.string(),
        delayMs: z.number().optional(),
        addInput: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
  ),
});

type ScenarioEntry = z.infer<typeof scenariosFileSchema>['scenarios'][string][number];

function isFailureKind(value: string): value is FailureKind {
  return (FAILURES as readonly string[]).includes(value);
}

/** The problem of a SLOW_REPLY entry: its delay must pass the 15-second call limit and stay at most 20 seconds. */
function slowReplyProblem(entry: ScenarioEntry): string | undefined {
  const delayMs = entry.delayMs;
  const valid = delayMs !== undefined && Number.isInteger(delayMs) && delayMs > CALL_TIMEOUT_MS && delayMs <= MAX_SLOW_REPLY_MS;
  return valid
    ? undefined
    : `SLOW_REPLY at ${entry.key} needs a delayMs greater than ${CALL_TIMEOUT_MS} and at most ${MAX_SLOW_REPLY_MS}, got ${String(delayMs)}`;
}

/** The problem of a FIGURE_IN_TOOL_CALL entry: it needs an addInput and a reply with a posting call. */
function figureProblem(entry: ScenarioEntry, reply: ModelReply): string | undefined {
  if (entry.addInput === undefined) {
    return `FIGURE_IN_TOOL_CALL at ${entry.key} needs an addInput`;
  }
  const posts = reply.selection.kind === 'TOOL_CALLS' && reply.selection.calls.some((call) => call.tool === POSTING_TOOL);
  return posts ? undefined : `FIGURE_IN_TOOL_CALL at ${entry.key} needs a reply with a ${POSTING_TOOL} call`;
}

/** The problem of one scenario entry, in plain words; none when it can be armed. */
function problemOf(entry: ScenarioEntry, replies: ModelReplies): string | undefined {
  if (!isFailureKind(entry.failure)) {
    return `failure ${entry.failure} at ${entry.key} is not one of ${FAILURES.join(', ')}`;
  }
  if (!KEY_PATTERN.test(entry.key)) {
    return `key ${entry.key} is not a call key of the form CONSUMER/step/call`;
  }
  const reply = replies.replies.get(entry.key);
  if (reply === undefined) {
    return `key ${entry.key} has no stored reply`;
  }
  if (entry.failure === 'SLOW_REPLY') {
    return slowReplyProblem(entry);
  }
  return entry.failure === 'FIGURE_IN_TOOL_CALL' ? figureProblem(entry, reply) : undefined;
}

/**
 * Loads the scenarios file and arms the failures of the named scenario, checked against the stored replies. No name:
 * nothing is armed. An unknown name or an invalid entry fails the start with a message that names the problem.
 */
export function loadScenario(file: string, name: string | undefined, replies: ModelReplies): ArmedFailures {
  if (name === undefined) {
    return new Map();
  }
  const result = scenariosFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!result.success) {
    throw new Error(`The scenarios file ${file} is not valid: ${z.prettifyError(result.error)}`);
  }
  const entries = result.data.scenarios[name];
  if (entries === undefined) {
    const known = Object.keys(result.data.scenarios).join(', ');
    throw new Error(`The scenario ${name} is not in ${file}. Known scenarios: ${known}.`);
  }
  const problems = entries.map((entry) => problemOf(entry, replies)).filter((problem) => problem !== undefined);
  const keys = entries.map((entry) => entry.key);
  problems.push(...keys.filter((key, index) => keys.indexOf(key) !== index).map((key) => `key ${key} is armed more than once`));
  if (problems.length > 0) {
    throw new Error(`The scenario ${name} cannot be armed: ${problems.join('; ')}.`);
  }
  return new Map(entries.map((entry) => [entry.key, { ...entry, failure: entry.failure as FailureKind }]));
}

/** The completion body with its single result replaced by `result`. */
function withResult(body: CompletionBody, result: CompletionResult): CompletionBody {
  return { ...body, intermediate_results: { llm: result }, final_result: result };
}

/** The completion body with the message and finish reason of its first choice changed by `change`. */
function withChoice(
  body: CompletionBody,
  change: (choice: CompletionResult['choices'][number]) => CompletionResult['choices'][number],
): CompletionBody {
  const result = body.final_result;
  return withResult(body, { ...result, choices: result.choices.map((choice, index) => (index === 0 ? change(choice) : choice)) });
}

/** The tool calls with `change` applied to the first one that satisfies `match`. */
function changeFirstCall(
  calls: CompletionToolCall[],
  match: (call: CompletionToolCall) => boolean,
  change: (call: CompletionToolCall) => CompletionToolCall,
): CompletionToolCall[] {
  const index = calls.findIndex(match);
  return calls.map((call, n) => (n === index ? change(call) : call));
}

function withToolCalls(body: CompletionBody, change: (calls: CompletionToolCall[]) => CompletionToolCall[]): CompletionBody {
  return withChoice(body, (choice) => ({ ...choice, message: { ...choice.message, tool_calls: change(choice.message.tool_calls ?? []) } }));
}

/** The answer of an armed key, from its normal completion body, as the plan's failure table states it. */
export function armedAnswer(armed: ArmedFailure, body: CompletionBody): ArmedAnswer {
  const key = armed.key;
  switch (armed.failure) {
    case 'SERVER_ERROR':
      return { outcome: { ...completionError(500, 'Internal server error.', 'LLM Module'), key } };
    case 'RATE_LIMIT':
      return { outcome: { ...completionError(429, 'Too many requests. Try again later.', 'LLM Module'), key } };
    case 'INPUT_FILTER':
      return {
        outcome: { ...completionError(400, 'The prompt was blocked by the input filter.', 'Filtering Module - Input Filter'), key },
      };
    case 'SLOW_REPLY':
      return { outcome: { key, status: 200, body }, delayMs: armed.delayMs };
    case 'OUTPUT_FILTER':
      return {
        outcome: {
          key,
          status: 200,
          body: withChoice(body, (choice) => ({ ...choice, message: { role: 'assistant', content: '' }, finish_reason: 'content_filter' })),
        },
      };
    case 'MALFORMED_REPLY':
      return {
        outcome: {
          key,
          status: 200,
          body: withToolCalls(body, (calls) =>
            changeFirstCall(
              calls,
              () => true,
              (call) => ({ ...call, function: { ...call.function, arguments: '{' } }),
            ),
          ),
        },
      };
    case 'FIGURE_IN_TOOL_CALL':
      return {
        outcome: {
          key,
          status: 200,
          body: withToolCalls(body, (calls) =>
            changeFirstCall(
              calls,
              (call) => call.function.name === POSTING_TOOL,
              (call) => {
                const input = JSON.parse(call.function.arguments) as Record<string, unknown>;
                return { ...call, function: { ...call.function, arguments: JSON.stringify({ ...input, ...armed.addInput }) } };
              },
            ),
          ),
        },
      };
  }
}
