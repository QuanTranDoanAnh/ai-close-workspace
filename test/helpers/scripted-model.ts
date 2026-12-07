import type {
  ClassificationRequest,
  MessageIntent,
  ModelConsumer,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolSelection,
  ToolSelectionRequest,
} from '../../srv/ports/model.port';

/**
 * Test doubles behind the model port (F-05 decision 3, TEST-04): no live model, no network.
 * A scripted model answers from a given sequence, a throwing model fails every call, and a
 * recording model passes calls on to another port and keeps every request (R8).
 */

/** The material documents of the eight seeded receipts of 1010, 10/2026, in seed order. */
export const MATERIAL_DOCUMENTS = [
  '5000002001',
  '5000002002',
  '5000002003',
  '5000002004',
  '5000002005',
  '5000002006',
  '5000002007',
  '5000002008',
];

/** A model request as the port receives it. */
export type ModelRequest = ToolSelectionRequest | PhrasingRequest | ClassificationRequest;

/** The eight values of closeworkspace.MessageIntent, in the order of architecture 5.2. */
export const MESSAGE_INTENTS: MessageIntent[] = [
  'START_CLOSE_RUN',
  'ASK_BLOCKERS',
  'EXPLAIN_PROPOSAL',
  'SHOW_EVIDENCE',
  'REQUEST_DECISION',
  'SUMMARISE',
  'SCHEDULE_CHECK',
  'OUT_OF_SCOPE',
];

/** One call the double received, with the (possibly faked) clock time it started at. */
export interface RecordedCall {
  kind: 'selectTools' | 'phrase' | 'classify';
  request: ModelRequest;
  startedAt: number;
}

export interface ScriptedModelOptions {
  /** Tool selections per consumer, answered in order of the calls of that consumer. */
  selections?: Partial<Record<ModelConsumer, ToolSelection[]>>;
  /** Phrasing outputs, answered in order. */
  texts?: string[];
  /**
   * Classification answers, in order (INT-01). Typed `unknown` so that a test can script an answer that is not one
   * of the eight intents, or not a string at all, to check the validation of R7 (INT-01 AC-18).
   */
  intents?: unknown[];
  /** Delay of every answer in milliseconds (use fake timers for long delays). The double ignores the abort signal. */
  delayMs?: number;
  /** After the last scripted answer, repeat it instead of failing. */
  repeatLast?: boolean;
  /** Token counts returned with every answer. */
  tokens?: { input: number; output: number };
}

/** A model port that records every call. */
export interface RecordingModel extends ModelPort {
  readonly calls: RecordedCall[];
}

/** A tool-call iteration of the given calls. */
export function toolCalls(...calls: { tool: string; input: unknown }[]): ToolSelection {
  return { kind: 'TOOL_CALLS', calls };
}

/** The final answer of an agent loop. */
export const FINAL: ToolSelection = { kind: 'FINAL' };

/** Call 1 of the accruals step: read the receipts without invoice. */
export function readReceipts(): ToolSelection {
  return toolCalls({ tool: 'listUninvoicedReceipts', input: {} });
}

/** Call 2 of the accruals step: build one entry per material document, in one batch. */
export function buildEntries(materialDocuments: string[] = MATERIAL_DOCUMENTS): ToolSelection {
  return toolCalls(...materialDocuments.map((materialDocument) => ({ tool: 'buildAccrualEntry', input: { materialDocument } })));
}

/** Call 3 of the accruals step: request one posting per material document, in one batch. */
export function requestPostings(materialDocuments: string[] = MATERIAL_DOCUMENTS): ToolSelection {
  return toolCalls(...materialDocuments.map((materialDocument) => ({ tool: 'requestPosting', input: { materialDocument } })));
}

/** The storyline of steps 1 and 2 as a scripted model sees it: the same tool calls as the stored responses (AC-10, AC-15). */
export function storylineSelections(): Partial<Record<ModelConsumer, ToolSelection[]>> {
  return {
    CLOSING_ADVISOR: [toolCalls({ tool: 'listClosingTasks', input: {} }), FINAL],
    ACCRUALS: [readReceipts(), buildEntries(), requestPostings(), FINAL],
  };
}

function pause(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function pick<T>(answers: T[] | undefined, index: number, repeatLast: boolean): T | undefined {
  if (!answers || answers.length === 0) {
    return undefined;
  }
  if (index < answers.length) {
    return answers[index];
  }
  return repeatLast ? answers[answers.length - 1] : undefined;
}

/** A model port that answers from the given script and records every request. */
export function scriptedModel(options: ScriptedModelOptions = {}): RecordingModel {
  const calls: RecordedCall[] = [];
  const selectionCount = new Map<ModelConsumer, number>();
  let phraseCount = 0;
  let classifyCount = 0;
  const repeatLast = options.repeatLast ?? false;
  const tokens = options.tokens ?? { input: 0, output: 0 };
  return {
    calls,
    async selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
      calls.push({ kind: 'selectTools', request, startedAt: Date.now() });
      const consumer = request.key.consumer;
      const index = selectionCount.get(consumer) ?? 0;
      selectionCount.set(consumer, index + 1);
      const value = pick(options.selections?.[consumer], index, repeatLast);
      await pause(options.delayMs ?? 0);
      if (!value) {
        throw new Error(`The scripted model has no tool selection ${index + 1} for ${consumer}`);
      }
      return { value, inputTokens: tokens.input, outputTokens: tokens.output };
    },
    async phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
      calls.push({ kind: 'phrase', request, startedAt: Date.now() });
      const value = pick(options.texts, phraseCount, repeatLast);
      phraseCount += 1;
      await pause(options.delayMs ?? 0);
      if (value === undefined) {
        throw new Error(`The scripted model has no phrasing ${phraseCount}`);
      }
      return { value, inputTokens: tokens.input, outputTokens: tokens.output };
    },
    async classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
      calls.push({ kind: 'classify', request, startedAt: Date.now() });
      const value = pick(options.intents, classifyCount, repeatLast);
      classifyCount += 1;
      await pause(options.delayMs ?? 0);
      if (value === undefined) {
        throw new Error(`The scripted model has no classification ${classifyCount}`);
      }
      return { value: value as MessageIntent, inputTokens: tokens.input, outputTokens: tokens.output };
    },
  };
}

/** A model port that fails every call; stands in for a live adapter that must never be reached (AC-9, AC-14). */
export function throwingModel(): RecordingModel {
  const calls: RecordedCall[] = [];
  return {
    calls,
    selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
      calls.push({ kind: 'selectTools', request, startedAt: Date.now() });
      return Promise.reject(new Error('This model adapter must not be called'));
    },
    phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
      calls.push({ kind: 'phrase', request, startedAt: Date.now() });
      return Promise.reject(new Error('This model adapter must not be called'));
    },
    classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
      calls.push({ kind: 'classify', request, startedAt: Date.now() });
      return Promise.reject(new Error('This model adapter must not be called'));
    },
  };
}

/** A model port that records every request and passes it on to the inner port (AC-31). */
export function recordingModel(inner: ModelPort): RecordingModel {
  const calls: RecordedCall[] = [];
  return {
    calls,
    selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
      calls.push({ kind: 'selectTools', request, startedAt: Date.now() });
      return inner.selectTools(request);
    },
    phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
      calls.push({ kind: 'phrase', request, startedAt: Date.now() });
      return inner.phrase(request);
    },
    classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
      calls.push({ kind: 'classify', request, startedAt: Date.now() });
      return inner.classify(request);
    },
  };
}

/** A request as JSON, without its abort signal: what goes to a model. */
export function serialisedRequest(request: ModelRequest): string {
  return JSON.stringify(request, (key, value: unknown) => (key === 'signal' ? undefined : value));
}
