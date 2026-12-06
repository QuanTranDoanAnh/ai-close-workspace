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
