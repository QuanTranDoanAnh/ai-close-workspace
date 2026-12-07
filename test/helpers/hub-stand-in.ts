import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import cds from '@sap/cds';
import type { ModelConsumer, ToolCall, ToolSelection } from '../../srv/ports/model.port';
import { ROOT } from './model';
import type { StandIn } from './http-stand-in';
import { startStandIn } from './http-stand-in';

/**
 * A stand-in for the orchestration service of the generative AI hub (F-10, TEST-04): a local HTTP server on 127.0.0.1
 * that speaks the completion API of @sap-ai-sdk/orchestration 2.x as the SDK sends and expects it.
 *
 * Request: POST <destination url>/v2/inference/deployments/<deploymentId>/v2/completion, header `ai-resource-group`,
 * body `{ config: { modules: { prompt_templating: { prompt: { template, tools }, model: { name, params } }, filtering } },
 * messages_history?, placeholder_values? }`.
 * Answer: `{ request_id, intermediate_results, final_result: { choices: [{ index, message, finish_reason }], usage } }`,
 * or an error body `{ error: { request_id, code, message, location } }` with an HTTP error status.
 *
 * The live adapter ignores the replay key, so the stand-in tells the consumer from the tool names of the request
 * (no tools: a phrasing request; `classifyMessage`: the conversation, INT-01) and numbers the calls of each consumer in arrival order (call 1, 2, ...). It answers
 * call n of a consumer with reply n of that consumer's list and records every request (path, headers and body).
 */

/** Who a request came from: an agent, told by its tools, or a phrasing request without tools. */
export type HubConsumer = ModelConsumer | 'PHRASING' | 'UNKNOWN';

/** Token counts a reply reports in `usage`. */
export interface HubTokens {
  input: number;
  output: number;
}

/** One answer of the stand-in. */
export type HubReply =
  /** The model chooses tools; `argumentsText` replaces the JSON of the input (for malformed arguments). */
  | { kind: 'toolCalls'; calls: { tool: string; input?: unknown; argumentsText?: string }[]; tokens?: HubTokens }
  /** The model answers with text and no tool calls (finish reason stop): a final result or a phrasing. */
  | { kind: 'text'; text: string; tokens?: HubTokens }
  /** The service answers with an HTTP error status. */
  | { kind: 'httpError'; status: number }
  /** The output filter blocked the model reply: HTTP 200, empty content, finish reason content_filter. */
  | { kind: 'outputFiltered'; tokens?: HubTokens }
  /** The input filter blocked the prompt: HTTP 400 from the filtering module. */
  | { kind: 'inputFiltered' }
  /** The service never answers. */
  | { kind: 'hang' };

/** A request the stand-in received. */
export interface HubRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  /** The raw body text as sent. */
  raw: string;
  body: CompletionBody;
  consumer: HubConsumer;
  /** Number of this request among the requests of its consumer, from 1. */
  callNo: number;
}

/** The parts of the completion request body the tests read. */
export interface CompletionBody {
  config?: { modules?: ModuleConfig | ModuleConfig[] };
  messages_history?: HubMessage[];
  placeholder_values?: Record<string, string>;
}

export interface ModuleConfig {
  prompt_templating?: {
    prompt?: { template?: HubMessage[]; tools?: HubTool[] };
    model?: { name?: string; params?: Record<string, unknown> };
  };
  filtering?: { input?: { filters?: unknown[] }; output?: { filters?: unknown[] } };
}

export interface HubMessage {
  role: string;
  content?: unknown;
  tool_calls?: { id: string; type: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface HubTool {
  type: string;
  function: { name: string; description?: string; parameters?: Record<string, unknown>; strict?: boolean | null };
}

export interface HubStandIn extends StandIn {
  /** The destination to give the live adapter: the stand-in instead of the hub, no token fetch. */
  destination: { url: string };
  /** Every request received, in arrival order. */
  readonly requests: HubRequest[];
  /** The requests of one consumer, in arrival order. */
  requestsOf(consumer: HubConsumer): HubRequest[];
}

export interface HubStandInOptions {
  /** Replies per consumer: call n of a consumer gets reply n - 1 of its list. */
  replies: Partial<Record<HubConsumer, HubReply[]>>;
  /** Token counts of every reply without its own (default 1,200 input and 85 output, F-10 AC-7). */
  tokens?: HubTokens;
}

/** The hub configuration of the tests: deployment, resource group and model (Q2). */
export const HUB_CONFIG = { deploymentId: 'dstandin0001', resourceGroup: 'default', modelName: 'stand-in-model' } as const;

/** The token counts of F-10 AC-7. */
export const AC7_TOKENS: HubTokens = { input: 1200, output: 85 };

/** Which agent a request belongs to, by the tools it offers (F-05 agents of steps 1 and 2). */
const CONSUMER_BY_TOOL: Record<string, ModelConsumer> = {
  listClosingTasks: 'CLOSING_ADVISOR',
  listUninvoicedReceipts: 'ACCRUALS',
  buildAccrualEntry: 'ACCRUALS',
  requestPosting: 'ACCRUALS',
  classifyMessage: 'CONVERSATION',
};

/** The stored storyline responses next to the replay adapter. */
export const STORED_RESPONSES_FILE = path.join(ROOT, 'srv', 'adapters', 'model', 'storyline-responses.json');

/** A stored response as the tests read it from the file (both the F-05 and the recorded form). */
export interface StoredEntry {
  consumer: ModelConsumer;
  stepSeqNo: number;
  callNo: number;
  placeholder?: string;
  recording?: { model?: unknown; recordedOn?: unknown };
  promptHash?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
  selection?: ToolSelection;
  phrasing?: string;
}

/** Reads a stored responses file (default: the delivered one); a list, or an object with a `responses` list. */
export function readStoredEntries(file: string = STORED_RESPONSES_FILE): StoredEntry[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(parsed) ? parsed : (parsed as { responses?: unknown }).responses;
  if (!Array.isArray(list)) {
    throw new Error(`${file} holds no list of responses`);
  }
  return list as StoredEntry[];
}

/** `CONSUMER/step/call` of a key. */
export function keyText(key: { consumer: string; stepSeqNo: number; callNo: number }): string {
  return `${key.consumer}/${key.stepSeqNo}/${key.callNo}`;
}

/** A reply choosing the given tool calls. */
export function toolCallsReply(...calls: ToolCall[]): HubReply {
  return { kind: 'toolCalls', calls: calls.map((call) => ({ tool: call.tool, input: call.input })) };
}

/** The classification answer of the live request shape: one `classifyMessage` call with the given intent (INT-01). */
export function classifyReply(intent: string, tokens?: HubTokens): HubReply {
  return { kind: 'toolCalls', calls: [{ tool: 'classifyMessage', input: { intent } }], ...(tokens && { tokens }) };
}

/** A reply with tool calls whose arguments are not valid JSON (F-10 AC-11). */
export function malformedReply(tool: string, argumentsText = '{"materialDocument": "5000002001"'): HubReply {
  return { kind: 'toolCalls', calls: [{ tool, argumentsText }] };
}

/** A reply with text and no tool calls: the final result of a tool loop, or a phrasing. */
export function textReply(text: string): HubReply {
  return { kind: 'text', text };
}

/** The final result of a tool loop. */
export function finalReply(): HubReply {
  return textReply('Done.');
}

export function httpErrorReply(status: number): HubReply {
  return { kind: 'httpError', status };
}

export function outputFilteredReply(): HubReply {
  return { kind: 'outputFiltered' };
}

export function inputFilteredReply(): HubReply {
  return { kind: 'inputFiltered' };
}

export function hangReply(): HubReply {
  return { kind: 'hang' };
}

/** A stored tool selection or phrasing as the hub reply that would have produced it. */
export function replyOf(entry: StoredEntry): HubReply {
  if (entry.phrasing !== undefined) {
    return textReply(entry.phrasing);
  }
  if (entry.selection?.kind === 'TOOL_CALLS') {
    return toolCallsReply(...entry.selection.calls);
  }
  return finalReply();
}

/** The stored responses as hub replies per consumer, in call order (phrasings under PHRASING). */
export function repliesFromStored(entries: StoredEntry[] = readStoredEntries()): Partial<Record<HubConsumer, HubReply[]>> {
  const replies: Partial<Record<HubConsumer, HubReply[]>> = {};
  const sorted = [...entries].sort((a, b) => a.stepSeqNo - b.stepSeqNo || a.callNo - b.callNo);
  for (const entry of sorted) {
    const consumer: HubConsumer = entry.phrasing !== undefined ? 'PHRASING' : entry.consumer;
    (replies[consumer] ??= []).push(replyOf(entry));
  }
  return replies;
}

/** The module configuration of a request (the first one of a fallback list). */
export function modulesOf(body: CompletionBody): ModuleConfig {
  const modules = body.config?.modules;
  return (Array.isArray(modules) ? modules[0] : modules) ?? {};
}

/** The tool names a request offers. */
export function toolNamesOf(body: CompletionBody): string[] {
  return (modulesOf(body).prompt_templating?.prompt?.tools ?? []).map((tool) => tool.function.name);
}

/** All messages of a request: message history and prompt template. */
export function messagesOf(body: CompletionBody): HubMessage[] {
  return [...(body.messages_history ?? []), ...(modulesOf(body).prompt_templating?.prompt?.template ?? [])];
}

/** Every string anywhere in a request body, joined: what the model would read, including JSON inside messages. */
export function stringsOf(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stringsOf).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([name, inner]) => `${name}\n${stringsOf(inner)}`)
      .join('\n');
  }
  return String(value);
}

function consumerOf(body: CompletionBody): HubConsumer {
  const names = toolNamesOf(body);
  if (names.length === 0) {
    return 'PHRASING';
  }
  return CONSUMER_BY_TOOL[names[0] ?? ''] ?? 'UNKNOWN';
}

function usage(tokens: HubTokens): Record<string, number> {
  return { prompt_tokens: tokens.input, completion_tokens: tokens.output, total_tokens: tokens.input + tokens.output };
}

function completion(requestId: string, message: Record<string, unknown>, finishReason: string, tokens: HubTokens): unknown {
  const result = {
    id: `chatcmpl-${requestId}`,
    object: 'chat.completion',
    created: 1793440800,
    model: HUB_CONFIG.modelName,
    choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: finishReason }],
    usage: usage(tokens),
  };
  return { request_id: requestId, intermediate_results: { llm: result }, final_result: result };
}

function send(response: http.ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

function answer(response: http.ServerResponse, reply: HubReply | undefined, requestId: string, defaults: HubTokens): void {
  if (reply === undefined) {
    send(response, 500, {
      error: { request_id: requestId, code: 500, message: 'The stand-in hub has no reply for this call.', location: 'Stand-in' },
    });
    return;
  }
  switch (reply.kind) {
    case 'toolCalls': {
      const toolCalls = reply.calls.map((call, n) => ({
        id: `call_${requestId}_${n + 1}`,
        type: 'function',
        function: { name: call.tool, arguments: call.argumentsText ?? JSON.stringify(call.input ?? {}) },
      }));
      send(response, 200, completion(requestId, { content: '', tool_calls: toolCalls }, 'tool_calls', reply.tokens ?? defaults));
      return;
    }
    case 'text':
      send(response, 200, completion(requestId, { content: reply.text }, 'stop', reply.tokens ?? defaults));
      return;
    case 'httpError':
      send(response, reply.status, {
        error: { request_id: requestId, code: reply.status, message: 'Internal server error.', location: 'LLM Module' },
      });
      return;
    case 'outputFiltered': {
      const body = completion(requestId, { content: '' }, 'content_filter', reply.tokens ?? defaults) as Record<string, unknown>;
      body.intermediate_results = {
        ...(body.intermediate_results as Record<string, unknown>),
        output_filtering: { message: '1 of 1 choices failed the output filter.', data: { choices: [{ index: 0 }] } },
      };
      send(response, 200, body);
      return;
    }
    case 'inputFiltered':
      send(response, 400, {
        error: {
          request_id: requestId,
          code: 400,
          message: 'Prompt filtered due to safety violations. Please modify the prompt and try again.',
          location: 'Filtering Module - Input Filter',
          intermediate_results: { input_filtering: { message: 'Prompt filtered due to safety violations.' } },
        },
      });
      return;
    case 'hang':
      return;
  }
}

/** The request body as JSON; an empty or unreadable body counts as empty. */
function parseBody(raw: string): CompletionBody {
  try {
    return (raw === '' ? {} : JSON.parse(raw)) as CompletionBody;
  } catch {
    return {};
  }
}

/**
 * The answer of the model access lookups the readiness check sends before a live run (F-11 plan, readiness check):
 * the deployment, the resource group and the model list, each 200 with the stand-in's configuration; `undefined` for
 * any other request. Lookups are not completion requests and are not recorded in `requests`.
 */
function lookupAnswer(method: string, url: string, base: string): unknown {
  if (method !== 'GET') {
    return undefined;
  }
  const route = url.split('?')[0] ?? '';
  if (/^\/v2\/lm\/deployments\/[^/]+$/.test(route)) {
    return {
      id: HUB_CONFIG.deploymentId,
      deploymentUrl: `${base}/v2/inference/deployments/${HUB_CONFIG.deploymentId}`,
      scenarioId: 'orchestration',
      status: 'RUNNING',
      targetStatus: 'RUNNING',
    };
  }
  const group = /^\/v2\/admin\/resourceGroups\/([^/]+)$/.exec(route);
  if (group !== null) {
    return { resourceGroupId: group[1], status: 'PROVISIONED' };
  }
  if (route === '/v2/lm/scenarios/foundation-models/models') {
    return {
      count: 1,
      resources: [{ model: HUB_CONFIG.modelName, executableId: 'stand-in-executable', description: 'Stand-in model.', versions: [] }],
    };
  }
  return undefined;
}

/** Starts a hub stand-in on 127.0.0.1 with the given replies. */
export async function startHubStandIn(options: HubStandInOptions): Promise<HubStandIn> {
  const requests: HubRequest[] = [];
  const defaults = options.tokens ?? AC7_TOKENS;
  let base = '';
  const standIn = await startStandIn((request, response) => {
    const lookup = lookupAnswer(String(request.method), String(request.url), base);
    if (lookup !== undefined) {
      request.resume();
      send(response, 200, lookup);
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = parseBody(raw);
      const consumer = consumerOf(body);
      const callNo = requests.filter((earlier) => earlier.consumer === consumer).length + 1;
      requests.push({ method: String(request.method), path: String(request.url), headers: request.headers, raw, body, consumer, callNo });
      answer(response, options.replies[consumer]?.[callNo - 1], `req${requests.length}`, defaults);
    });
  });
  base = standIn.url;
  return {
    ...standIn,
    destination: { url: standIn.url },
    requests,
    requestsOf: (consumer) => requests.filter((request) => request.consumer === consumer),
  };
}

/** The hub configuration under cds.env.requires.generativeAiHub (Q2, decision 3). */
interface HubEnv {
  credentials?: unknown;
  deploymentId?: string;
  modelName?: string;
  resourceGroup?: string;
  [name: string]: unknown;
}

function requires(): Record<string, unknown> {
  return cds.env.requires as unknown as Record<string, unknown>;
}

/**
 * Sets cds.env.requires.generativeAiHub for a test and returns a function that restores the previous entry.
 * `undefined` for a part removes it; the default configures a complete hub (binding present, deployment, model).
 */
export function configureHub(parts: Partial<HubEnv> = {}): () => void {
  const previous = requires().generativeAiHub;
  const next: HubEnv = {
    ...((previous ?? {}) as HubEnv),
    credentials: { standIn: true },
    deploymentId: HUB_CONFIG.deploymentId,
    modelName: HUB_CONFIG.modelName,
    resourceGroup: HUB_CONFIG.resourceGroup,
    ...parts,
  };
  for (const name of Object.keys(next)) {
    if (next[name] === undefined) {
      delete next[name];
    }
  }
  requires().generativeAiHub = next;
  return () => {
    requires().generativeAiHub = previous;
  };
}

/** Removes the whole hub configuration (no binding, no deployment, no model) and returns the restore function. */
export function unconfigureHub(): () => void {
  return configureHub({ credentials: undefined, deploymentId: undefined, modelName: undefined });
}
