import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type {
  ModelCallFailure,
  ModelCallKey,
  ModelConsumer,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolSelection,
  ToolSelectionRequest,
} from '../../ports/model.port';

/** The stored storyline responses, next to this file (F-05 decision 4). */
const STORYLINE_FILE = path.join(__dirname, 'storyline-responses.json');

const CONSUMERS = ['CLOSING_ADVISOR', 'ACCRUALS', 'INTERCOMPANY', 'CASH_MATCHING', 'RECEIVABLES', 'CONVERSATION'] as const;

const toolCallSchema = z.strictObject({ tool: z.string().min(1), input: z.unknown() });

const selectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('TOOL_CALLS'), calls: z.array(toolCallSchema).min(1) }),
  z.strictObject({ kind: z.literal('FINAL') }),
]);

const storedResponseSchema = z
  .strictObject({
    consumer: z.enum(CONSUMERS),
    stepSeqNo: z.number().int().positive(),
    callNo: z.number().int().positive(),
    placeholder: z.string().min(1),
    selection: selectionSchema.optional(),
    phrasing: z.string().optional(),
  })
  .refine((response) => (response.selection === undefined) !== (response.phrasing === undefined), {
    message: 'a stored response holds either a selection or a phrasing',
  });

const storedResponsesSchema = z.array(storedResponseSchema);

/** One stored model response, identified by agent, step and call number (decision 4). */
export interface StoredResponse {
  consumer: ModelConsumer;
  stepSeqNo: number;
  callNo: number;
  /** Marks the response as hand-written, to be replaced by a recorded one in F-10 (AC-11). */
  placeholder: string;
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

/** Reads and validates the stored storyline responses; an invalid file fails at load. */
function loadStoryline(): StoredResponse[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(STORYLINE_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`ReplayModelAdapter: ${STORYLINE_FILE} could not be read: ${(error as Error).message}`, { cause: error });
  }
  return parseResponses(raw);
}

function parseResponses(raw: unknown): StoredResponse[] {
  const result = storedResponsesSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`ReplayModelAdapter: invalid stored responses: ${z.prettifyError(result.error)}`);
  }
  return result.data as StoredResponse[];
}

/**
 * ModelPort that answers from stored responses (AD-07; F-05 decisions 3 and 4). The lookup uses agent, step and call
 * number only; prompt content is ignored (AC-12). A missing response rejects with 'model.replayMiss' (AC-14): there is
 * no fallback and no other call. Token counts are 0 (decision 6).
 */
export class ReplayModelAdapter implements ModelPort {
  private readonly responses: Map<string, StoredResponse>;

  constructor(responses?: StoredResponse[]) {
    const list = responses === undefined ? loadStoryline() : parseResponses(responses);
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
    const selection = this.responses.get(keyText(request.key))?.selection;
    if (selection === undefined) {
      return Promise.reject(new ReplayMissError(request.key));
    }
    return Promise.resolve({ value: structuredClone(selection), inputTokens: 0, outputTokens: 0 });
  }

  phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
    const phrasing = this.responses.get(keyText(request.key))?.phrasing;
    if (phrasing === undefined) {
      return Promise.reject(new ReplayMissError(request.key));
    }
    return Promise.resolve({ value: phrasing, inputTokens: 0, outputTokens: 0 });
  }
}
