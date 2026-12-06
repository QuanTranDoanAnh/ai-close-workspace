import fs from 'node:fs';
import { z } from 'zod';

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

/** Model access, consumers, tools and replies of the mock, loaded and checked once at start. */
export interface ModelReplies {
  access: ModelAccess;
  consumers: { consumer: string; stepSeqNo: number; tools: string[] }[];
  replies: Map<string, ModelReply>;
}

/** The longest delay the data file may state: under the 15-second call limit of the live path (R7). */
const MAX_DELAY_MS = 14000;

const keyFields = {
  consumer: z.string().min(1),
  stepSeqNo: z.number().int().positive(),
  callNo: z.number().int().positive(),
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
  tokens: z.array(
    z.object({
      ...keyFields,
      inputTokens: z.number().int().positive(),
      outputTokens: z.number().int().positive(),
      delayMs: z.number().int().min(0).max(MAX_DELAY_MS),
    }),
  ),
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

/**
 * Loads the stored selections and the mock's model access, token counts and delays. Every deployment's resource group
 * must be a known resource group. Every stored selection of a configured consumer needs
 * exactly one token entry and every token entry a stored selection; otherwise the load fails.
 */
export function loadModelReplies(responsesFile: string, dataFile: string): ModelReplies {
  const stored = readJson(responsesFile, storedResponsesSchema, 'stored responses');
  const data = readJson(dataFile, modelDataSchema, 'mock model data');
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
  return { access: { resourceGroups: data.resourceGroups, deployments: data.deployments }, consumers, replies };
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
