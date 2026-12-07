import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import cds from '@sap/cds';
import type { AccessRequest, Outcome } from './model-access';
import { answerLookup, checkCompletionAccess, checkModelServed, completionError, isLookupPath } from './model-access';
import type { ModelReplies, ModelReply } from './model-replies';
import { classifyText, consumerOfTools, isClassification, keyText, loadModelReplies, selectReply } from './model-replies';
import type { ArmedFailures, CompletionBody } from './scenarios';
import { armedAnswer, loadScenario } from './scenarios';

const LOG = cds.log('mock-model');
const HOST = '127.0.0.1';
const COMPLETION_PATH = /^\/v2\/inference\/deployments\/([A-Za-z0-9-]+)\/v2\/completion$/;
const DEFAULT_RESPONSES_FILE = path.join(__dirname, '..', 'srv', 'adapters', 'model', 'storyline-responses.json');
const DEFAULT_DATA_FILE = path.join(__dirname, 'model-data.json');
const DEFAULT_SCENARIOS_FILE = path.join(__dirname, 'scenarios.json');
const INVALID_BODY = 'The body is not a valid completion request.';

export interface MockModelOptions {
  port: number;
  responsesFile?: string;
  dataFile?: string;
  /** The file of the failure scenarios; default `mock-model/scenarios.json`. */
  scenariosFile?: string;
  /** The scenario whose failures are armed; none: every call is answered normally. */
  scenario?: string;
  /** Wait the `delayMs` of each key before its answer; default false. */
  delays?: boolean;
  /** How the mock waits; default a timer that `close()` cancels. Tests pass a recorder. */
  sleep?: (ms: number) => Promise<void>;
}

/** One answer to a completion request: key `CONSUMER/step/call` (`""` for a refusal), and the delay waited in ms. */
export interface MockModelAnswer {
  key: string;
  status: number;
  body: unknown;
  delayMs: number;
}

/** One lookup the mock answered: deployment, resource group or model list. */
export interface MockModelLookup {
  path: string;
  status: number;
}

/** A running mock model service: its base URL, the answers and lookups it sent, and a way to stop it. */
export interface MockModel {
  url: string;
  answers: readonly MockModelAnswer[];
  lookups: readonly MockModelLookup[];
  close(): Promise<void>;
}

/** The parts of a completion request the mock reads. */
interface RequestMessage {
  role?: unknown;
  content?: unknown;
  tool_calls?: unknown;
}

interface PromptTemplating {
  prompt?: { template?: RequestMessage[]; tools?: { function?: { name?: unknown } }[] };
  model?: { name?: unknown };
}

interface CompletionRequest {
  config?: { modules?: { prompt_templating?: PromptTemplating } | { prompt_templating?: PromptTemplating }[] };
  messages_history?: RequestMessage[];
}

/** An answer with the delay to wait before it is sent; `forced` waits even with delays off (an armed slow reply). */
interface Answer {
  outcome: Outcome;
  delayMs: number;
  forced?: boolean;
}

/** The mock's state while it runs: data, options and what it recorded. */
interface Context {
  replies: ModelReplies;
  armed: ArmedFailures;
  delays: boolean;
  sleep: (ms: number) => Promise<void>;
  baseUrl: string;
  answers: MockModelAnswer[];
  lookups: MockModelLookup[];
}

/** The prompt templating module of a request (the first one of a fallback list), if the body is a completion request. */
function promptTemplatingOf(raw: string): { request: CompletionRequest; templating: PromptTemplating } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== 'object') {
    return undefined;
  }
  const request = parsed as CompletionRequest;
  const modules = request.config?.modules;
  const first = Array.isArray(modules) ? modules[0] : modules;
  const templating = first?.prompt_templating;
  return templating !== null && typeof templating === 'object' ? { request, templating } : undefined;
}

/** 1 + the number of assistant messages with tool calls in the message history and the prompt template. */
function callNumberOf(request: CompletionRequest, templating: PromptTemplating): number {
  const messages = [...(request.messages_history ?? []), ...(templating.prompt?.template ?? [])];
  const earlier = messages.filter(
    (message) => message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length > 0,
  );
  return earlier.length + 1;
}

/** The text of the last user message of a request; the classification is chosen from it (INT-01 Q4). */
function userTextOf(request: CompletionRequest, templating: PromptTemplating): string {
  const messages = [...(request.messages_history ?? []), ...(templating.prompt?.template ?? [])];
  const user = messages.filter((message) => message.role === 'user').at(-1);
  return typeof user?.content === 'string' ? user.content : '';
}

/** The completion body of a stored reply, in the shape of the completion API. */
function completionBody(reply: ModelReply, modelName: unknown): CompletionBody {
  const requestId = `mock-${reply.consumer}-${reply.stepSeqNo}-${reply.callNo}`;
  const message =
    reply.selection.kind === 'TOOL_CALLS'
      ? {
          role: 'assistant' as const,
          content: '',
          tool_calls: reply.selection.calls.map((call, n) => ({
            id: reply.toolCallId ?? `call_${reply.consumer}_${reply.stepSeqNo}_${reply.callNo}_${n + 1}`,
            type: 'function' as const,
            function: { name: call.tool, arguments: JSON.stringify(call.input ?? {}) },
          })),
        }
      : { role: 'assistant' as const, content: 'Done.' };
  const result = {
    id: `chatcmpl-${requestId}`,
    object: 'chat.completion' as const,
    created: 0,
    model: modelName,
    choices: [{ index: 0, message, finish_reason: reply.selection.kind === 'TOOL_CALLS' ? 'tool_calls' : 'stop' }],
    usage: {
      prompt_tokens: reply.inputTokens,
      completion_tokens: reply.outputTokens,
      total_tokens: reply.inputTokens + reply.outputTokens,
    },
  };
  return { request_id: requestId, intermediate_results: { llm: result }, final_result: result };
}

function readBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function answerOf(outcome: Outcome, delayMs = 0): Answer {
  return { outcome, delayMs };
}

/** The answer of a stored reply: the failure armed at its key, else the reply itself, each with its delay. */
function replyAnswer(armed: ArmedFailures, reply: ModelReply, modelName: unknown): Answer {
  const key = keyText(reply);
  const body = completionBody(reply, modelName);
  const failure = armed.get(key);
  if (failure === undefined) {
    return answerOf({ key, status: 200, body }, reply.delayMs);
  }
  const answer = armedAnswer(failure, body);
  return answer.delayMs === undefined
    ? answerOf(answer.outcome, reply.delayMs)
    : { outcome: answer.outcome, delayMs: answer.delayMs, forced: true };
}

/**
 * Answers one completion request in the order of the contract: resource group, deployment, deployment in the group,
 * body, model served, then the failure armed at the key, else the stored reply for the key. The same request always
 * gets the same answer.
 */
function answerCompletion(
  { replies, armed }: Pick<Context, 'replies' | 'armed'>,
  deploymentId: string,
  resourceGroup: string | undefined,
  raw: string,
): Answer {
  const deployment = checkCompletionAccess(replies.access, deploymentId, resourceGroup);
  if ('status' in deployment) {
    return answerOf(deployment);
  }
  const parsed = promptTemplatingOf(raw);
  if (parsed === undefined) {
    return answerOf(completionError(400, INVALID_BODY));
  }
  const { request, templating } = parsed;
  const refusal = checkModelServed(deployment, templating.model?.name);
  if (refusal !== undefined) {
    return answerOf(refusal);
  }
  const toolNames = (templating.prompt?.tools ?? []).map((tool) => String(tool.function?.name ?? ''));
  const consumer = toolNames.length === 0 ? undefined : consumerOfTools(replies, toolNames);
  const reply = consumer === undefined ? undefined : selectReply(replies, { ...consumer, callNo: callNumberOf(request, templating) });
  if (reply === undefined) {
    return answerOf(completionError(404, 'The mock model service has no reply for this request.'));
  }
  const answered = isClassification(replies, reply) ? classifyText(replies, reply, userTextOf(request, templating)) : reply;
  return replyAnswer(armed, answered, templating.model?.name);
}

/** The resource group of the `AI-Resource-Group` header; a missing or empty header is none. */
function resourceGroupOf(request: http.IncomingMessage): string | undefined {
  const header = request.headers['ai-resource-group'];
  const value = (Array.isArray(header) ? header[0] : header)?.trim();
  return value === undefined || value === '' ? undefined : value;
}

/** A sleep on timers that `cancelAll` clears, so that a stopped mock leaves no pending delay behind. */
function cancellableSleep(): { sleep: (ms: number) => Promise<void>; cancelAll: () => void } {
  const timers = new Set<NodeJS.Timeout>();
  return {
    sleep: (ms) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          resolve();
        }, ms);
        timers.add(timer);
      }),
    cancelAll: () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      timers.clear();
    },
  };
}

function send(response: http.ServerResponse, outcome: Outcome): void {
  if (response.destroyed || response.headersSent) {
    return;
  }
  response.writeHead(outcome.status, { 'Content-Type': 'application/json', ...outcome.headers });
  response.end(JSON.stringify(outcome.body));
}

/** Answers a completion request and waits its delay when delays are on; refusals are answered at once. */
async function handleCompletion(context: Context, request: http.IncomingMessage, deploymentId: string): Promise<Answer> {
  if (request.method !== 'POST') {
    return answerOf(completionError(405, 'The completion path accepts POST only.', undefined, { Allow: 'POST' }));
  }
  const answer = answerCompletion(context, deploymentId, resourceGroupOf(request), await readBody(request));
  const delayMs = context.delays || answer.forced === true ? answer.delayMs : 0;
  if (delayMs > 0) {
    await context.sleep(delayMs);
  }
  return answerOf(answer.outcome, delayMs);
}

/** Routes one request to a lookup, the completion path, or 404, and records it. Every answer is JSON, never a page. */
async function handle(context: Context, request: http.IncomingMessage, route: string): Promise<Answer> {
  if (isLookupPath(route)) {
    const access: AccessRequest = {
      method: request.method ?? '',
      path: route,
      resourceGroup: resourceGroupOf(request),
      baseUrl: context.baseUrl,
    };
    const outcome = answerLookup(context.replies.access, access);
    context.lookups.push({ path: route, status: outcome.status });
    return answerOf(outcome);
  }
  const deploymentId = COMPLETION_PATH.exec(route)?.[1];
  if (deploymentId === undefined) {
    return answerOf(completionError(404, 'The mock model service has no such path.'));
  }
  const answer = await handleCompletion(context, request, deploymentId);
  const { key, status, body } = answer.outcome;
  context.answers.push({ key, status, body, delayMs: answer.delayMs });
  return answer;
}

/** The log line of a request: method, path, status, key and delay; never a body (R8). */
function logLine(method: string, route: string, answer: Answer): string {
  const key = answer.outcome.key === '' ? '' : ` for ${answer.outcome.key}`;
  return `${method} ${route} answered ${answer.outcome.status}${key} after ${answer.delayMs} ms`;
}

/**
 * Starts the mock model service on 127.0.0.1; port 0 takes a free port. Loads and checks the stored responses, the
 * model access, the token counts and the delays once at start, and rejects when they do not match.
 */
export async function startMockModel(options: MockModelOptions): Promise<MockModel> {
  const replies = loadModelReplies(options.responsesFile ?? DEFAULT_RESPONSES_FILE, options.dataFile ?? DEFAULT_DATA_FILE);
  const armed = loadScenario(options.scenariosFile ?? DEFAULT_SCENARIOS_FILE, options.scenario, replies);
  const timers = cancellableSleep();
  const context: Context = {
    replies,
    armed,
    delays: options.delays === true,
    sleep: options.sleep ?? timers.sleep,
    baseUrl: '',
    answers: [],
    lookups: [],
  };
  const server = http.createServer((request, response) => {
    const route = (request.url ?? '').split('?')[0] ?? '';
    const method = request.method ?? '';
    void handle(context, request, route)
      .catch(() => answerOf(completionError(400, INVALID_BODY)))
      .then((answer) => {
        send(response, answer.outcome);
        LOG.info(logLine(method, route, answer));
      });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const url = `http://${HOST}:${port}`;
  context.baseUrl = url;
  LOG.info(
    `serving ${replies.replies.size} model replies at ${url}, scenario ${options.scenario ?? 'none'}, delays ${context.delays ? 'on' : 'off'}`,
  );
  return {
    url,
    answers: context.answers,
    lookups: context.lookups,
    close: () =>
      new Promise<void>((resolve, reject) => {
        timers.cancelAll();
        server.closeAllConnections();
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          LOG.info('stopped');
          resolve();
        });
      }),
  };
}
