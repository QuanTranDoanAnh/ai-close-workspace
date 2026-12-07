/**
 * Model calls (architecture 5.4, 7.6; F-05 decisions 4 and 6): every call of an agent or the conversation goes
 * through here. Each call logs its key and prompt hash, is cancelled after its time limit, validates the answer,
 * and counts as usage only when the port returned a response. A failed call writes no trace event (decision 10).
 */
import { createHash } from 'node:crypto';
import cds from '@sap/cds';
import { z } from 'zod';
import { checkPhrasing } from '../policy/number-check';
import type { TextRef } from '../policy/permission-check';
import type {
  ClassificationRequest,
  MessageIntent,
  ModelCallFailure,
  ModelCallKey,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolSelection,
  ToolSelectionRequest,
} from '../ports/model.port';
import { countModelCall } from './model-usage';

const LOG = cds.log('model');

const MS_PER_SECOND = 1000;

/** Limits of the agent loop (architecture 5.3, 7.6; decision 2). */
export const AGENT_LIMITS = { iterations: 8, stepBudgetMs: 30_000, modelCallMs: 15_000 } as const;
const UNRESOLVED_PLACEHOLDER = /\{\w+\}/;

const selectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('TOOL_CALLS'),
    calls: z.array(z.strictObject({ tool: z.string().min(1), input: z.unknown() })).min(1),
  }),
  z.strictObject({ kind: z.literal('FINAL') }),
]);

/** The message intents of architecture 5.2, offered to the model for a classification (INT-01). */
export const MESSAGE_INTENTS: readonly MessageIntent[] = [
  'START_CLOSE_RUN',
  'ASK_BLOCKERS',
  'EXPLAIN_PROPOSAL',
  'SHOW_EVIDENCE',
  'REQUEST_DECISION',
  'SUMMARISE',
  'SCHEDULE_CHECK',
  'OUT_OF_SCOPE',
];

/** The key of the one classification call of a message (INT-01 plan, ClassificationRequest). */
const CLASSIFICATION_KEY: ModelCallKey = { consumer: 'CONVERSATION', stepSeqNo: 1, callNo: 1 };

const intentSchema = z.enum(MESSAGE_INTENTS as [MessageIntent, ...MessageIntent[]]);

/** A failed model call with its plain-language text (shape of ModelCallFailure). */
export class ModelCallError extends Error implements ModelCallFailure {
  readonly text: TextRef;

  constructor(text: TextRef, options?: { cause?: unknown }) {
    super(`${text.key} ${text.args.join(' ')}`.trim(), options);
    this.name = 'ModelCallError';
    this.text = text;
  }
}

/** Whether a rejection has the shape of a failed model call (adapters reject with that shape, not with this class). */
export function isModelCallFailure(error: unknown): error is ModelCallFailure {
  if (typeof error !== 'object' || error === null || !('text' in error)) {
    return false;
  }
  const text = (error as { text: unknown }).text;
  if (typeof text !== 'object' || text === null) {
    return false;
  }
  const { key, args } = text as { key?: unknown; args?: unknown };
  return typeof key === 'string' && Array.isArray(args) && args.every((arg) => typeof arg === 'string');
}

/** JSON with sorted object keys, so that the same content always gives the same text. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== 'object' || Array.isArray(inner)) {
      return inner;
    }
    const record = inner as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((name) => [name, record[name]]),
    );
  });
}

/** The sha256 of the prompt content; key and signal are not part of it (decision 4). */
function promptHash(content: unknown): string {
  return createHash('sha256').update(canonicalJson(content)).digest('hex');
}

/** The prompt hash of a tool selection, as logged for the call (F-05 AC-13; F-10 AC-23). */
export function selectionPromptHash(content: Pick<ToolSelectionRequest, 'task' | 'tools' | 'transcript'>): string {
  const { task, tools, transcript } = content;
  return promptHash({ kind: 'selectTools', task, tools, transcript });
}

/** The prompt hash of a classification: the text and the intent list (INT-01). */
export function classificationPromptHash(content: Pick<ClassificationRequest, 'text' | 'intents'>): string {
  return promptHash({ kind: 'classify', text: content.text, intents: content.intents });
}

/** The prompt hash of a phrasing, as logged for the call (F-05 AC-13; F-10 AC-23). */
export function phrasingPromptHash(content: Pick<PhrasingRequest, 'instruction' | 'placeholders'>): string {
  return promptHash({ kind: 'phrase', instruction: content.instruction, placeholders: content.placeholders });
}

function logCall(key: ModelCallKey, hash: string): void {
  LOG.info(`model call: agent ${key.consumer}, step ${key.stepSeqNo}, call ${key.callNo}, prompt hash ${hash}`);
}

/** Runs the port call with an abort signal and cancels it after timeoutMs, whether or not the adapter honours the signal. */
async function withTimeout<T>(call: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ModelCallError({ key: 'model.timeout', args: [String(Math.round(timeoutMs / MS_PER_SECOND))] }));
    }, timeoutMs);
  });
  const answer = call(controller.signal);
  answer.catch(() => undefined); // a late rejection after the timeout is not reported again
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function counted<T>(runId: string, key: ModelCallKey, response: ModelResponse<T>): Promise<T> {
  await countModelCall(runId, key.consumer, { input: response.inputTokens, output: response.outputTokens });
  return response.value;
}

/** Asks the model for the next tool calls (architecture 5.3); rejects with a ModelCallFailure shape on any failure. */
export async function callSelectTools(
  port: ModelPort,
  request: Omit<ToolSelectionRequest, 'signal'>,
  runId: string,
  timeoutMs: number,
): Promise<ToolSelection> {
  const { key } = request;
  logCall(key, selectionPromptHash(request));
  const response = await withTimeout((signal) => port.selectTools({ ...request, signal }), timeoutMs);
  const value = await counted(runId, key, response);
  const parsed = selectionSchema.safeParse(value);
  if (!parsed.success) {
    LOG.warn('model answer rejected by validation:', z.prettifyError(parsed.error));
    throw new ModelCallError({ key: 'model.answerInvalid', args: [] });
  }
  return parsed.data;
}

/**
 * Asks the model to phrase a text with {name} placeholders (architecture 5.4; R4, R13). The model sees the names only;
 * the values are substituted afterwards. A figure that is not in the input data, or a placeholder without a value,
 * rejects the call with 'model.numberCheckFailed'.
 */
export async function callPhrasing(
  port: ModelPort,
  request: Omit<PhrasingRequest, 'signal' | 'placeholders'>,
  values: Record<string, string>,
  runId: string,
): Promise<string> {
  const placeholders = Object.keys(values).sort();
  const { key, instruction } = request;
  logCall(key, phrasingPromptHash({ instruction, placeholders }));
  const response = await withTimeout((signal) => port.phrase({ key, instruction, placeholders, signal }), AGENT_LIMITS.modelCallMs);
  const output = await counted(runId, key, response);
  if (typeof output !== 'string') {
    throw new ModelCallError({ key: 'model.answerInvalid', args: [] });
  }
  const checked = checkPhrasing({ output, instruction, values });
  if (!checked.ok || UNRESOLVED_PLACEHOLDER.test(checked.text)) {
    throw new ModelCallError({ key: 'model.numberCheckFailed', args: [] });
  }
  return checked.text;
}

/**
 * Asks the model for the intent of a typed message (INT-01 plan task 8; Q2, R4): key CONVERSATION/1/1, the (masked)
 * text and the eight intents, nothing else (R8). Cancelled after timeoutMs; an answer that is not one of the eight
 * intents rejects with 'model.answerInvalid' (R7). Not counted here: the conversation handler counts the call with the
 * run it starts, or without a run (Q6).
 */
export async function callClassification(
  port: ModelPort,
  text: string,
  timeoutMs: number,
): Promise<{ value: MessageIntent; inputTokens: number; outputTokens: number }> {
  const intents = [...MESSAGE_INTENTS];
  logCall(CLASSIFICATION_KEY, classificationPromptHash({ text, intents }));
  const response = await withTimeout((signal) => port.classify({ key: { ...CLASSIFICATION_KEY }, text, intents, signal }), timeoutMs);
  const parsed = intentSchema.safeParse(response.value);
  if (!parsed.success) {
    LOG.warn('classification answer rejected by validation');
    throw new ModelCallError({ key: 'model.answerInvalid', args: [] });
  }
  return { value: parsed.data, inputTokens: response.inputTokens, outputTokens: response.outputTokens };
}
