import fs from 'node:fs';
import { z } from 'zod';
import path from 'node:path';
import type { MessageExample } from '../srv/policy/message-match';
import { nearestIntent } from '../srv/policy/message-match';

/** A model call of the storyline: consumer, step and call number. */
export interface ReplyKey {
  consumer: string;
  stepSeqNo: number;
  callNo: number;
}

/** The choice of the model for one call: tool calls, or the final result. */
export type ReplySelection = { kind: 'TOOL_CALLS'; calls: { tool: string; input: unknown }[] } | { kind: 'FINAL' };

/** One reply the mock can serve: the stored selection with the token counts and the delay of the mock's data file. */
export interface ModelReply extends ReplyKey {
  selection: ReplySelection;
  /** The ID of the tool call, when it must not be derived from the key (a classification reply holds no digit, R4). */
  toolCallId?: string;
  inputTokens: number;
  outputTokens: number;
  delayMs: number;
}

/** A deployment the mock knows: its resource group and the models it serves. */
export interface MockDeployment {
  id: string;
  resourceGroup: string;
  models: string[];
}

/** The model access the mock knows: resource groups and deployments. */
export interface ModelAccess {
  resourceGroups: string[];
  deployments: MockDeployment[];
}

/**
 * The classification of a typed message (INT-01 Q4, D7): its call key, the tool that answers it, and the shared example
 * list the intent is chosen from, the same the replay adapter uses.
 */
export interface MockClassification extends ReplyKey {
  tool: string;
  examples: MessageExample[];
  threshold: number;
}

/** Model access, consumers, tools and replies of the mock, loaded and checked once at start. */
export interface ModelReplies {
  access: ModelAccess;
  consumers: { consumer: string; stepSeqNo: number; tools: string[] }[];
  replies: Map<string, ModelReply>;
  classification: MockClassification;
}

/** The longest delay the data file may state: under the 15-second call limit of the live path (R7). */
const MAX_DELAY_MS = 14000;

const keyFields = {
  consumer: z.string().min(1),
  stepSeqNo: z.number().int().positive(),
  callNo: z.number().int().positive(),
};

/** The shared example list next to the replay adapter, the same file the replay adapter reads (INT-01 D7). */
const DEFAULT_EXAMPLES_FILE = path.join(__dirname, '..', 'srv', 'adapters', 'model', 'message-examples.json');

const INTENTS = [
  'START_CLOSE_RUN',
  'ASK_BLOCKERS',
  'EXPLAIN_PROPOSAL',
  'SHOW_EVIDENCE',
  'REQUEST_DECISION',
  'SUMMARISE',
  'SCHEDULE_CHECK',
  'OUT_OF_SCOPE',
] as const;

const examplesSchema = z.object({
  threshold: z.number().gt(0).max(1),
  tokens: z.object({ inputTokens: z.number().int().positive(), outputTokens: z.number().int().positive() }),
  examples: z.array(z.object({ intent: z.enum(INTENTS), text: z.string().min(1) })).min(1),
});

const usageFields = {
  inputTokens: z.number().int().positive(),
  outputTokens: z.number().int().positive(),
  delayMs: z.number().int().min(0).max(MAX_DELAY_MS),
};

const selectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TOOL_CALLS'), calls: z.array(z.object({ tool: z.string().min(1), input: z.unknown() })).min(1) }),
  z.object({ kind: z.literal('FINAL') }),
]);

/** The parts of a stored response the mock reads; the other fields of both stored forms are left alone. */
const storedResponsesSchema = z.array(z.object({ ...keyFields, selection: selectionSchema.optional() }));

const modelDataSchema = z.object({
  note: z.string(),
  resourceGroups: z.array(z.string().min(1)).min(1),
  deployments: z
    .array(
      z.object({ id: z.string().regex(/^[A-Za-z0-9-]+$/), resourceGroup: z.string().min(1), models: z.array(z.string().min(1)).min(1) }),
    )
    .min(1),
  consumers: z.record(z.string().min(1), z.object({ stepSeqNo: z.number().int().positive(), tools: z.array(z.string().min(1)).min(1) })),
  tokens: z.array(z.object({ ...keyFields, ...usageFields })),
  classification: z.object({ ...keyFields, tool: z.string().min(1), ...usageFields }),
});

/** The text form `CONSUMER/step/call` of a key. */
export function keyText(key: ReplyKey): string {
  return `${key.consumer}/${key.stepSeqNo}/${key.callNo}`;
}

function readJson<T>(file: string, schema: z.ZodType<T>, what: string): T {
  const result = schema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!result.success) {
    throw new Error(`The ${what} file ${file} is not valid: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function duplicates(keys: string[]): string[] {
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}

type ClassificationData = z.infer<typeof modelDataSchema>['classification'];

/**
 * The classification entry of the mock data with the shared example list (INT-01 plan task 7, D7, D10). Its token
 * counts must equal the stored ones of the list, so that the mock and the replay adapter report the same usage. The
 * reply under its key is a template: the intent is chosen per request by `classifyText`.
 */
function classificationOf(
  entry: ClassificationData,
  examplesFile: string | undefined,
): { classification: MockClassification; consumer: { consumer: string; stepSeqNo: number; tools: string[] }; reply: ModelReply } {
  const list = readJson(examplesFile ?? DEFAULT_EXAMPLES_FILE, examplesSchema, 'example list');
  if (list.tokens.inputTokens !== entry.inputTokens || list.tokens.outputTokens !== entry.outputTokens) {
    throw new Error('The mock model data does not match the example list: the classification token counts differ');
  }
  const key = { consumer: entry.consumer, stepSeqNo: entry.stepSeqNo, callNo: entry.callNo };
  return {
    classification: { ...key, tool: entry.tool, examples: list.examples, threshold: list.threshold },
    consumer: { consumer: entry.consumer, stepSeqNo: entry.stepSeqNo, tools: [entry.tool] },
    reply: {
      ...key,
      selection: { kind: 'TOOL_CALLS', calls: [{ tool: entry.tool, input: { intent: 'OUT_OF_SCOPE' } }] },
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      delayMs: entry.delayMs,
    },
  };
}

/** The classification reply for a typed text: the template with the intent of the nearest example (INT-01 Q4, D7). */
export function classifyText(replies: ModelReplies, reply: ModelReply, text: string): ModelReply {
  const { tool, examples, threshold } = replies.classification;
  const intent = nearestIntent(text, examples, threshold);
  return { ...reply, toolCallId: 'call_classification', selection: { kind: 'TOOL_CALLS', calls: [{ tool, input: { intent } }] } };
}

/** Whether a reply is the classification of a typed message. */
export function isClassification(replies: ModelReplies, reply: ModelReply): boolean {
  return keyText(reply) === keyText(replies.classification);
}

/**
 * Loads the stored selections and the mock's model access, token counts and delays. Every deployment's resource group
 * must be a known resource group. Every stored selection of a configured consumer needs
 * exactly one token entry and every token entry a stored selection; otherwise the load fails.
 */
export function loadModelReplies(responsesFile: string, dataFile: string, examplesFile?: string): ModelReplies {
  const stored = readJson(responsesFile, storedResponsesSchema, 'stored responses');
  const data = readJson(dataFile, modelDataSchema, 'mock model data');
  const classification = classificationOf(data.classification, examplesFile);
  const consumers = Object.entries(data.consumers).map(([consumer, entry]) => ({ consumer, ...entry }));
  const selections = stored.filter(
    (entry) => entry.selection !== undefined && consumers.some((consumer) => consumer.consumer === entry.consumer),
  );
  const selectionKeys = selections.map(keyText);
  const tokenKeys = data.tokens.map(keyText);
  const problems = [
    ...data.deployments
      .filter((deployment) => !data.resourceGroups.includes(deployment.resourceGroup))
      .map((deployment) => `deployment ${deployment.id} names the unknown resource group ${deployment.resourceGroup}`),
    ...duplicates(data.deployments.map((deployment) => deployment.id)).map((id) => `deployment ${id} occurs more than once`),
    ...duplicates(selectionKeys).map((key) => `stored selection ${key} occurs more than once`),
    ...duplicates(tokenKeys).map((key) => `token entry ${key} occurs more than once`),
    ...selectionKeys.filter((key) => !tokenKeys.includes(key)).map((key) => `stored selection ${key} has no token entry`),
    ...tokenKeys.filter((key) => !selectionKeys.includes(key)).map((key) => `token entry ${key} has no stored selection`),
  ];
  if (problems.length > 0) {
    throw new Error(`The mock model data does not match the stored responses: ${problems.join('; ')}`);
  }
  const replies = new Map<string, ModelReply>();
  for (const entry of selections) {
    const tokens = data.tokens.find((token) => keyText(token) === keyText(entry));
    if (entry.selection !== undefined && tokens !== undefined) {
      replies.set(keyText(entry), {
        consumer: entry.consumer,
        stepSeqNo: entry.stepSeqNo,
        callNo: entry.callNo,
        selection: entry.selection,
        inputTokens: tokens.inputTokens,
        outputTokens: tokens.outputTokens,
        delayMs: tokens.delayMs,
      });
    }
  }
  replies.set(keyText(classification.reply), classification.reply);
  return {
    access: { resourceGroups: data.resourceGroups, deployments: data.deployments },
    consumers: [...consumers, classification.consumer],
    replies,
    classification: classification.classification,
  };
}

/** The consumer whose tool set equals the offered tool names, if any. */
export function consumerOfTools(replies: ModelReplies, toolNames: string[]): { consumer: string; stepSeqNo: number } | undefined {
  const offered = [...new Set(toolNames)].sort();
  const match = replies.consumers.find((consumer) => {
    const own = [...new Set(consumer.tools)].sort();
    return own.length === offered.length && own.every((tool, index) => tool === offered[index]);
  });
  return match === undefined ? undefined : { consumer: match.consumer, stepSeqNo: match.stepSeqNo };
}

/** The reply stored for a key, if any. */
export function selectReply(replies: ModelReplies, key: ReplyKey): ModelReply | undefined {
  return replies.replies.get(keyText(key));
}
