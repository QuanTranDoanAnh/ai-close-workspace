import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type {
  ClassificationRequest,
  MessageIntent,
  ModelCallFailure,
  ModelCallKey,
  ModelConsumer,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolSelection,
  ToolSelectionRequest,
} from '../../ports/model.port';
import type { MessageExample } from '../../policy/message-match';
import { nearestIntent } from '../../policy/message-match';

/** The stored storyline responses, next to this file (F-05 decision 4). */
export const STORYLINE_RESPONSES_FILE = path.join(__dirname, 'storyline-responses.json');

/** The shared example list of the classification, next to this file; the mock reads it too (INT-01 Q4, D7). */
export const MESSAGE_EXAMPLES_FILE = path.join(__dirname, 'message-examples.json');

const MESSAGE_INTENTS = [
  'START_CLOSE_RUN',
  'ASK_BLOCKERS',
  'EXPLAIN_PROPOSAL',
  'SHOW_EVIDENCE',
  'REQUEST_DECISION',
  'SUMMARISE',
  'SCHEDULE_CHECK',
  'OUT_OF_SCOPE',
] as const;

const messageExamplesSchema = z.strictObject({
  note: z.string(),
  threshold: z.number().gt(0).max(1),
  tokens: z.strictObject({ inputTokens: z.number().int().positive(), outputTokens: z.number().int().positive() }),
  examples: z.array(z.strictObject({ intent: z.enum(MESSAGE_INTENTS), text: z.string().trim().min(1) })).min(1),
});

/** The stored example list of the classification: threshold, stored token counts and examples (INT-01 Q4, D10). */
export interface MessageExamples {
  threshold: number;
  tokens: { inputTokens: number; outputTokens: number };
  examples: MessageExample[];
}

/** Reads and validates the shared example list; an invalid file fails at load. */
export function loadMessageExamples(file: string = MESSAGE_EXAMPLES_FILE): MessageExamples {
  const result = messageExamplesSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!result.success) {
    throw new Error(`The example list ${file} is not valid: ${z.prettifyError(result.error)}`);
  }
  const { threshold, tokens, examples } = result.data;
  return { threshold, tokens, examples };
}

const CONSUMERS = ['CLOSING_ADVISOR', 'ACCRUALS', 'INTERCOMPANY', 'CASH_MATCHING', 'RECEIVABLES', 'CONVERSATION'] as const;

const toolCallSchema = z.strictObject({ tool: z.string().min(1), input: z.unknown() });

const selectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('TOOL_CALLS'), calls: z.array(toolCallSchema).min(1) }),
  z.strictObject({ kind: z.literal('FINAL') }),
]);

const keySchema = {
  consumer: z.enum(CONSUMERS),
  stepSeqNo: z.number().int().positive(),
  callNo: z.number().int().positive(),
  selection: selectionSchema.optional(),
  phrasing: z.string().optional(),
};

/** A response recorded from a live run (F-10): tokens of the live call, its prompt hash, model and recording date. */
const recordedSchema = z.strictObject({
  ...keySchema,
  recording: z.strictObject({ model: z.string().min(1), recordedOn: z.iso.date() }),
  promptHash: z.string().regex(/^[0-9a-f]{64}$/),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});

/** A hand-written response of the F-05 form; it carries no tokens and counts 0 (F-10 plan, stored responses). */
const handWrittenSchema = z.strictObject({ ...keySchema, placeholder: z.string().min(1) });

const storedResponseSchema = z
  .union([recordedSchema, handWrittenSchema])
  .refine((response) => (response.selection === undefined) !== (response.phrasing === undefined), {
    message: 'a stored response holds either a selection or a phrasing',
  });

const storedResponsesSchema = z.array(storedResponseSchema);

/**
 * One stored model response, identified by agent, step and call number (decision 4). Either recorded from a live run
 * (recording, promptHash and tokens; F-10) or hand-written in the F-05 form (placeholder, tokens 0).
 */
export interface StoredResponse {
  consumer: ModelConsumer;
  stepSeqNo: number;
  callNo: number;
  /** Marks a hand-written response of the F-05 form. */
  placeholder?: string;
  /** Model and date of the live run the response was recorded from. */
  recording?: { model: string; recordedOn: string };
  /** The prompt hash of the recorded call, as logged (F-05 AC-13). */
  promptHash?: string;
  inputTokens?: number;
  outputTokens?: number;
  selection?: ToolSelection;
  phrasing?: string;
}

/** A failed replay; carries the ModelCallFailure shape of the model port. */
class ReplayMissError extends Error implements ModelCallFailure {
  readonly text: { key: string; args: string[] };

  constructor(key: ModelCallKey) {
    super(`No stored response for ${key.consumer}, step ${key.stepSeqNo}, call ${key.callNo}`);
    this.name = 'ReplayMissError';
    this.text = { key: 'model.replayMiss', args: [key.consumer, String(key.stepSeqNo), String(key.callNo)] };
  }
}

function keyText(key: ModelCallKey): string {
  return `${key.consumer}/${key.stepSeqNo}/${key.callNo}`;
}

/** The stored token counts of a response; a hand-written one has none and counts 0. */
function tokensOf(response: StoredResponse): { inputTokens: number; outputTokens: number } {
  return { inputTokens: response.inputTokens ?? 0, outputTokens: response.outputTokens ?? 0 };
}

/** Reads and validates the stored storyline responses; an invalid file fails at load. */
function loadStoryline(): StoredResponse[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(STORYLINE_RESPONSES_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`ReplayModelAdapter: ${STORYLINE_RESPONSES_FILE} could not be read: ${(error as Error).message}`, { cause: error });
  }
  return parseStoredResponses(raw);
}

/** Validates stored responses of either form; an invalid list fails with the validation errors. */
export function parseStoredResponses(raw: unknown): StoredResponse[] {
  const result = storedResponsesSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`ReplayModelAdapter: invalid stored responses: ${z.prettifyError(result.error)}`);
  }
  return result.data as StoredResponse[];
}

/**
 * ModelPort that answers from stored responses (AD-07; F-05 decisions 3 and 4). The lookup uses agent, step and call
 * number only; prompt content is ignored (AC-12). A missing response rejects with 'model.replayMiss' (AC-14): there is
 * no fallback and no other call. The token counts are the stored ones of the entry, whatever the prompt of the call
 * (F-10 AC-20, Q10); a hand-written entry counts 0.
 */
export class ReplayModelAdapter implements ModelPort {
  private readonly responses: Map<string, StoredResponse>;
  private examples?: MessageExamples;

  constructor(responses?: StoredResponse[]) {
    const list = responses === undefined ? loadStoryline() : parseStoredResponses(responses);
    this.responses = new Map();
    for (const response of list) {
      const key = keyText(response);
      if (this.responses.has(key)) {
        throw new Error(`ReplayModelAdapter: the stored responses hold ${key} more than once`);
      }
      this.responses.set(key, response);
    }
  }

  selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
    const response = this.responses.get(keyText(request.key));
    if (response?.selection === undefined) {
      return Promise.reject(new ReplayMissError(request.key));
    }
    return Promise.resolve({ value: structuredClone(response.selection), ...tokensOf(response) });
  }

  phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
    const response = this.responses.get(keyText(request.key));
    if (response?.phrasing === undefined) {
      return Promise.reject(new ReplayMissError(request.key));
    }
    return Promise.resolve({ value: response.phrasing, ...tokensOf(response) });
  }

  /** The intent of the nearest stored example, with the stored token counts; no network (INT-01 Q4, T9, D10). */
  classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
    this.examples ??= loadMessageExamples();
    const { examples, threshold, tokens } = this.examples;
    return Promise.resolve({ value: nearestIntent(request.text, examples, threshold), ...tokens });
  }
}
