import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MockModel, MockModelAnswer, MockModelOptions } from '../../mock-model/server';
import { startMockModel } from '../../mock-model/server';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import type { StandIn } from './http-stand-in';
import { startStandIn } from './http-stand-in';
import type { CompletionBody, StoredEntry } from './hub-stand-in';
import { STORED_RESPONSES_FILE, configureHub, readStoredEntries, stringsOf } from './hub-stand-in';
import { ROOT } from './model';

/**
 * Helpers of the F-10 tests of the local mock model service (mock-model/): the figures and identities its replies
 * must not hold, a recording proxy that keeps the requests the live adapter sends to the mock, temporary data files,
 * and spies on the replay adapter. Every address is 127.0.0.1 (TEST-04, AC-36).
 */

/**
 * The model access the mock knows (F-11 contract, model-data.json): deployment `mock-deployment` in resource group
 * `default`, serving model `mock-model`. Requests sent to the mock name these values (F-11 decision 5).
 */
export const MOCK_CONFIG = { deploymentId: 'mock-deployment', resourceGroup: 'default', modelName: 'mock-model' } as const;

/** The mock's own data file: consumers, tools and token counts (plan, contract). */
export const MOCK_DATA_FILE = path.join(ROOT, 'mock-model', 'model-data.json');

/** SAP or Joule identity, an e-mail address or a credential word (intent 11, R8; as the mock bank test). */
export const FORBIDDEN_IDENTITY = /\bsap\b|joule|@|password|secret/i;

/** The eight seeded receipt amounts in the formatted and the stored form, the accounts and the company codes (R4). */
export const FORBIDDEN_FIGURES = [
  '25,000.00',
  '4,800.00',
  '7,350.00',
  '9,900.00',
  '12,750.00',
  '3,260.00',
  '18,600.00',
  '48,200.00',
  '25000.00',
  '4800.00',
  '7350.00',
  '9900.00',
  '12750.00',
  '3260.00',
  '18600.00',
  '48200.00',
  '51000000',
  '21900000',
  '1010',
  '1710',
];

/** The expected ModelUsageStats of a mock run (plan: CLOSING_ADVISOR 2 / 1,550 / 24, ACCRUALS 4 / 8,860 / 467). */
export const MOCK_USAGE = {
  ACCRUALS: { calls: 4, inputTokens: 8860, outputTokens: 467 },
  CLOSING_ADVISOR: { calls: 2, inputTokens: 1550, outputTokens: 24 },
} as const;

/** The six keys of a mock run of steps 1 and 2, in call order. */
export const MOCK_RUN_KEYS = ['CLOSING_ADVISOR/1/1', 'CLOSING_ADVISOR/1/2', 'ACCRUALS/2/1', 'ACCRUALS/2/2', 'ACCRUALS/2/3', 'ACCRUALS/2/4'];

/** The parts of a completion answer the tests read. */
export interface CompletionAnswer {
  request_id?: string;
  final_result?: {
    created?: unknown;
    model?: unknown;
    choices?: {
      message?: { content?: unknown; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
      finish_reason?: unknown;
    }[];
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown };
  };
  error?: { code?: unknown; message?: unknown; location?: unknown };
}

/** The answer body as the completion shape. */
export function asAnswer(body: unknown): CompletionAnswer {
  return (body ?? {}) as CompletionAnswer;
}

/** The model content of an answer: message content and tool calls (not the token counts). */
export function modelContentOf(body: unknown): string {
  const choices = asAnswer(body).final_result?.choices ?? [];
  return stringsOf(choices.map((choice) => ({ content: choice.message?.content ?? '', tool_calls: choice.message?.tool_calls ?? [] })));
}

/** The tool inputs of an answer, parsed from the JSON arguments. */
export function toolInputsOf(body: unknown): Record<string, unknown>[] {
  const calls = asAnswer(body).final_result?.choices?.[0]?.message?.tool_calls ?? [];
  return calls.map((call) => JSON.parse(call.function.arguments) as Record<string, unknown>);
}

/** Input and output tokens an answer reports. */
export function usageOfAnswer(body: unknown): { inputTokens: number; outputTokens: number } {
  const usage = asAnswer(body).final_result?.usage;
  return { inputTokens: Number(usage?.prompt_tokens ?? 0), outputTokens: Number(usage?.completion_tokens ?? 0) };
}

/** One request that passed the recording proxy, with the answer of the mock. */
export interface ProxiedCall {
  path: string;
  body: CompletionBody;
  status: number;
  answer: unknown;
}

/** A request body as JSON; an unreadable body counts as empty. */
function parseRequest(raw: string): CompletionBody {
  try {
    return JSON.parse(raw) as CompletionBody;
  } catch {
    return {};
  }
}

export interface RecordingProxy extends StandIn {
  readonly calls: ProxiedCall[];
}

/**
 * A transparent proxy on 127.0.0.1 in front of the mock: forwards every request unchanged and keeps request and
 * answer, so that a test can relate a tool input to the tool results of the request that produced it (AC-29).
 */
export async function startRecordingProxy(target: string): Promise<RecordingProxy> {
  const calls: ProxiedCall[] = [];
  const standIn = await startStandIn((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const method = String(request.method);
      const group = request.headers['ai-resource-group'];
      const forwarded = fetch(`${target}${String(request.url)}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(typeof group === 'string' && { 'ai-resource-group': group }),
        },
        body: method === 'GET' || method === 'HEAD' ? undefined : raw,
      });
      void forwarded.then(
        async (answer) => {
          const text = await answer.text();
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = text;
          }
          calls.push({ path: String(request.url), body: parseRequest(raw), status: answer.status, answer: parsed });
          response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? 'application/json' });
          response.end(text);
        },
        () => {
          response.writeHead(502);
          response.end();
        },
      );
    });
  });
  return { ...standIn, calls };
}

/** Temporary stored responses and mock data files, written outside the repository and removed by `remove`. */
export interface MockFiles {
  responsesFile: string;
  dataFile: string;
  remove(): void;
}

interface MockData {
  note: string;
  consumers: Record<string, { stepSeqNo: number; tools: string[] }>;
  tokens: { consumer: string; stepSeqNo: number; callNo: number; inputTokens: number; outputTokens: number }[];
}

/** Reads the mock's data file. */
export function readMockData(): MockData {
  return JSON.parse(fs.readFileSync(MOCK_DATA_FILE, 'utf8')) as MockData;
}

/**
 * Writes copies of the stored responses and the mock data with the given changes to a temporary folder:
 * `dropResponse` removes a stored response, `dropTokens` removes a token entry (keys `CONSUMER/step/call`).
 */
export function writeMockFiles(changes: { dropResponse?: string[]; dropTokens?: string[] }): MockFiles {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-model-test-'));
  const key = (entry: { consumer: string; stepSeqNo: number; callNo: number }): string =>
    `${entry.consumer}/${entry.stepSeqNo}/${entry.callNo}`;
  const responses: StoredEntry[] = readStoredEntries(STORED_RESPONSES_FILE).filter(
    (entry) => !(changes.dropResponse ?? []).includes(key(entry)),
  );
  const data = readMockData();
  data.tokens = data.tokens.filter((entry) => !(changes.dropTokens ?? []).includes(key(entry)));
  const responsesFile = path.join(folder, 'storyline-responses.json');
  const dataFile = path.join(folder, 'model-data.json');
  fs.writeFileSync(responsesFile, JSON.stringify(responses, null, 2), 'utf8');
  fs.writeFileSync(dataFile, JSON.stringify(data, null, 2), 'utf8');
  return {
    responsesFile,
    dataFile,
    remove: () => fs.rmSync(folder, { recursive: true, force: true }),
  };
}

/** Spies on the three methods of the replay adapter; a live run or message must call none (AC-28, AC-32; INT-01 AC-5). */
export function spyOnReplay(): { calls(): number } {
  const select = jest.spyOn(ReplayModelAdapter.prototype, 'selectTools');
  const phrase = jest.spyOn(ReplayModelAdapter.prototype, 'phrase');
  const classify = jest.spyOn(ReplayModelAdapter.prototype, 'classify');
  return { calls: () => select.mock.calls.length + phrase.mock.calls.length + classify.mock.calls.length };
}

/*
 * F-11 helpers: the options and records of the realistic mock (plan, mock code interfaces), typed here so that the
 * tests compile against the F-10 mock until the F-11 mock exists, then read the same fields from it.
 */

/** The F-11 start options of the mock (plan, `MockModelOptions`). */
export interface F11MockOptions {
  port: number;
  responsesFile?: string;
  dataFile?: string;
  scenariosFile?: string;
  scenario?: string;
  delays?: boolean;
  sleep?: (ms: number) => Promise<void>;
}

/** One lookup the mock answered: deployment, resource group or model list (plan, `MockModelLookup`). */
export interface MockLookup {
  path: string;
  status: number;
}

/** Starts the mock with the F-11 options (scenario, delays, sleep) on 127.0.0.1. */
export function startMock(options: F11MockOptions): Promise<MockModel> {
  return startMockModel(options as MockModelOptions);
}

/** The lookups the mock recorded; a mock that records none fails the test (F-11 plan: `lookups`). */
export function lookupsOf(mock: MockModel): readonly MockLookup[] {
  const lookups = (mock as unknown as { lookups?: readonly MockLookup[] }).lookups;
  if (lookups === undefined) {
    throw new Error('The mock model service records no lookups');
  }
  return lookups;
}

/** The delay the mock waited before an answer, as it recorded it (F-11 plan: `answers[].delayMs`). */
export function delayOf(answer: MockModelAnswer): number | undefined {
  return (answer as unknown as { delayMs?: number }).delayMs;
}

/** A `sleep` that records each requested delay and resolves at once, so that no test waits (F-11 AC-25). */
export function sleepRecorder(): { sleep: (ms: number) => Promise<void>; calls: number[] } {
  const calls: number[] = [];
  return {
    calls,
    sleep: (ms: number) => {
      calls.push(ms);
      return Promise.resolve();
    },
  };
}

/** The delay of each key in the mock's data file (F-11 contract). */
export function dataDelays(): Record<string, number> {
  const tokens = (readMockData() as unknown as { tokens: { consumer: string; stepSeqNo: number; callNo: number; delayMs?: number }[] })
    .tokens;
  return Object.fromEntries(tokens.map((entry) => [`${entry.consumer}/${entry.stepSeqNo}/${entry.callNo}`, Number(entry.delayMs)]));
}

/** Hub configuration of the mock-model profile, pointed at `url`, with parts of the model access replaced. */
export function configureMock(url: string, parts: { deploymentId?: string; resourceGroup?: string; modelName?: string } = {}): () => void {
  return configureHub({ credentials: undefined, mockServiceUrl: url, ...MOCK_CONFIG, ...parts });
}

/** The tools each storyline consumer offers, by which the mock tells the consumer. */
const CONSUMER_TOOLS: Record<string, string[]> = {
  CLOSING_ADVISOR: ['listClosingTasks'],
  ACCRUALS: ['listUninvoicedReceipts', 'buildAccrualEntry', 'requestPosting'],
};

/** The completion path of a deployment. */
export function completionPath(deploymentId: string = MOCK_CONFIG.deploymentId): string {
  return `/v2/inference/deployments/${deploymentId}/v2/completion`;
}

/**
 * A minimal completion request body for a call key `CONSUMER/step/call`: the consumer's tools, the model name and
 * `call - 1` earlier assistant messages with tool calls, which is how the mock numbers the call.
 */
export function completionRequest(key: string, modelName: string = MOCK_CONFIG.modelName): string {
  const [consumer = '', , call = '1'] = key.split('/');
  const history = Array.from({ length: Number(call) - 1 }, (_unused, n) => [
    { role: 'assistant', content: '', tool_calls: [{ id: `c${n}`, type: 'function', function: { name: 'x', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: `c${n}`, content: '[]' },
  ]).flat();
  const tools = (CONSUMER_TOOLS[consumer] ?? []).map((name) => ({ type: 'function', function: { name, parameters: { type: 'object' } } }));
  return JSON.stringify({
    config: {
      modules: { prompt_templating: { prompt: { template: [{ role: 'user', content: 'Work.' }], tools }, model: { name: modelName } } },
    },
    messages_history: history,
  });
}

/** An answer of the mock read directly over HTTP. */
export interface DirectAnswer {
  status: number;
  contentType: string;
  text: string;
  body: unknown;
  headers: Headers;
}

/** Sends one request to the mock; `resourceGroup` null leaves the `AI-Resource-Group` header out. */
export async function sendToMock(
  base: string,
  path: string,
  init: { method?: string; body?: string; resourceGroup?: string | null; accept?: string } = {},
): Promise<DirectAnswer> {
  const group = init.resourceGroup === undefined ? MOCK_CONFIG.resourceGroup : init.resourceGroup;
  const response = await fetch(`${base}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      accept: init.accept ?? 'application/json',
      ...(group !== null && { 'ai-resource-group': group }),
      ...(init.body !== undefined && { 'content-type': 'application/json' }),
    },
    body: init.body,
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return { status: response.status, contentType: response.headers.get('content-type') ?? '', text, body, headers: response.headers };
}

/** Sends the completion request of a key to the mock. */
export function sendCompletion(
  base: string,
  key: string,
  init: { deploymentId?: string; modelName?: string; resourceGroup?: string | null } = {},
): Promise<DirectAnswer> {
  return sendToMock(base, completionPath(init.deploymentId), {
    body: completionRequest(key, init.modelName),
    resourceGroup: init.resourceGroup,
  });
}

/** Starts the mock, or returns the error it was refused with; a mock that starts is closed again at once (F-11 AC-21). */
export async function startRefusal(options: F11MockOptions): Promise<Error | undefined> {
  try {
    const mock = await startMock(options);
    await mock.close();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** Writes a scenarios file to a temporary folder; `remove` deletes it. */
export function writeScenariosFile(scenarios: Record<string, unknown[]>): { file: string; remove(): void } {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-model-scenarios-'));
  const file = path.join(folder, 'scenarios.json');
  fs.writeFileSync(file, JSON.stringify({ note: 'Test scenarios.', scenarios }, null, 2), 'utf8');
  return { file, remove: () => fs.rmSync(folder, { recursive: true, force: true }) };
}
