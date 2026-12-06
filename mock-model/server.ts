import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import cds from '@sap/cds';
import type { ModelReplies, ModelReply } from './model-replies';
import { consumerOfTools, keyText, loadModelReplies, selectReply } from './model-replies';

const LOG = cds.log('mock-model');
const HOST = '127.0.0.1';
const COMPLETION_PATH = /^\/v2\/inference\/deployments\/[A-Za-z0-9-]+\/v2\/completion$/;
const DEFAULT_RESPONSES_FILE = path.join(__dirname, '..', 'srv', 'adapters', 'model', 'storyline-responses.json');
const DEFAULT_DATA_FILE = path.join(__dirname, 'model-data.json');

export interface MockModelOptions {
  port: number;
  responsesFile?: string;
  dataFile?: string;
}

/** One answer the mock sent: key `CONSUMER/step/call`, or `""` for an error. */
export interface MockModelAnswer {
  key: string;
  status: number;
  body: unknown;
}

/** A running mock model service: its base URL, the answers it sent, and a way to stop it. */
export interface MockModel {
  url: string;
  answers: readonly MockModelAnswer[];
  close(): Promise<void>;
}

/** The parts of a completion request the mock reads. */
interface RequestMessage {
  role?: unknown;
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

interface Outcome {
  key: string;
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

function errorOutcome(status: number, message: string, headers?: Record<string, string>): Outcome {
  return {
    key: '',
    status,
    body: { error: { request_id: 'mock-error', code: status, message, location: 'Mock model service' } },
    headers,
  };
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

/** The completion body of a stored reply, in the shape of the completion API. */
function completionBody(reply: ModelReply, modelName: unknown): unknown {
  const requestId = `mock-${reply.consumer}-${reply.stepSeqNo}-${reply.callNo}`;
  const message =
    reply.selection.kind === 'TOOL_CALLS'
      ? {
          role: 'assistant',
          content: '',
          tool_calls: reply.selection.calls.map((call, n) => ({
            id: `call_${reply.consumer}_${reply.stepSeqNo}_${reply.callNo}_${n + 1}`,
            type: 'function',
            function: { name: call.tool, arguments: JSON.stringify(call.input ?? {}) },
          })),
        }
      : { role: 'assistant', content: 'Done.' };
  const result = {
    id: `chatcmpl-${requestId}`,
    object: 'chat.completion',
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

/** Answers one completion request from the stored replies; the same request always gets the same answer. */
function answerCompletion(replies: ModelReplies, raw: string): Outcome {
  const parsed = promptTemplatingOf(raw);
  if (parsed === undefined) {
    return errorOutcome(400, 'The body is not a valid completion request.');
  }
  const { request, templating } = parsed;
  const toolNames = (templating.prompt?.tools ?? []).map((tool) => String(tool.function?.name ?? ''));
  const consumer = toolNames.length === 0 ? undefined : consumerOfTools(replies, toolNames);
  const reply = consumer === undefined ? undefined : selectReply(replies, { ...consumer, callNo: callNumberOf(request, templating) });
  if (reply === undefined) {
    return errorOutcome(404, 'The mock model service has no reply for this request.');
  }
  return { key: keyText(reply), status: 200, body: completionBody(reply, templating.model?.name) };
}

function send(response: http.ServerResponse, outcome: Outcome): void {
  response.writeHead(outcome.status, { 'Content-Type': 'application/json', ...outcome.headers });
  response.end(JSON.stringify(outcome.body));
}

function readBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

async function handle(replies: ModelReplies, request: http.IncomingMessage): Promise<Outcome> {
  const url = new URL(request.url ?? '/', `http://${HOST}`);
  if (!COMPLETION_PATH.test(url.pathname)) {
    return errorOutcome(404, 'The mock model service has no such path.');
  }
  if (request.method !== 'POST') {
    return errorOutcome(405, 'The completion path accepts POST only.', { Allow: 'POST' });
  }
  return answerCompletion(replies, await readBody(request));
}

/**
 * Starts the mock model service on 127.0.0.1; port 0 takes a free port. Loads and checks the stored responses and
 * the token counts once at start, and rejects when they do not match.
 */
export async function startMockModel(options: MockModelOptions): Promise<MockModel> {
  const replies = loadModelReplies(options.responsesFile ?? DEFAULT_RESPONSES_FILE, options.dataFile ?? DEFAULT_DATA_FILE);
  const answers: MockModelAnswer[] = [];
  const server = http.createServer((request, response) => {
    const route = (request.url ?? '').split('?')[0];
    void handle(replies, request).then(
      (outcome) => {
        send(response, outcome);
        answers.push({ key: outcome.key, status: outcome.status, body: outcome.body });
        LOG.info(`${request.method ?? ''} ${route} answered ${outcome.status}${outcome.key === '' ? '' : ` for ${outcome.key}`}`);
      },
      () => {
        send(response, errorOutcome(400, 'The body is not a valid completion request.'));
        LOG.info(`${request.method ?? ''} ${route} answered 400`);
      },
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const url = `http://${HOST}:${port}`;
  LOG.info(`serving ${replies.replies.size} model replies at ${url}`);
  return {
    url,
    answers,
    close: () =>
      new Promise<void>((resolve, reject) => {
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
