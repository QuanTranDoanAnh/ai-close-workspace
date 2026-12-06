import fs from 'node:fs';
import { z } from 'zod';
import type { MockModel } from '../../mock-model/server';
import { startMockModel } from '../../mock-model/server';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import { accrualsAgent } from '../../srv/agents/accruals/accruals.agent';
import { closingAdvisorAgent } from '../../srv/agents/closing-advisor/closing-advisor.agent';
import type { ModelCallKey, PhrasingRequest, ToolDescription, ToolSelectionRequest, TranscriptEntry } from '../../srv/ports/model.port';
import { captureLog } from '../helpers/agent-run';
import { startHubStandIn } from '../helpers/hub-stand-in';
import {
  FORBIDDEN_IDENTITY,
  MOCK_CONFIG,
  MOCK_DATA_FILE,
  MOCK_RUN_KEYS,
  asAnswer,
  readMockData,
  toolInputsOf,
  usageOfAnswer,
  writeMockFiles,
} from '../helpers/mock-model';
import { MATERIAL_DOCUMENTS } from '../helpers/scripted-model';

/** The tools of an agent as the agent loop describes them to the model (F-05). */
function toolsOf(agent: { tools: readonly { name: string; description: string; input: z.ZodType }[] }): ToolDescription[] {
  return agent.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.input) as Record<string, unknown>,
  }));
}

/** An intercompany tool: a consumer the mock has no replies for (AC-33). */
const INTERCOMPANY_TOOLS: ToolDescription[] = [
  { name: 'listIntercompanyItems', description: 'Lists the open intercompany items.', inputSchema: { type: 'object', properties: {} } },
];

/** A transcript of `rounds` earlier tool calls with their results: the request is call `rounds + 1`. */
function transcriptOf(tool: string, rounds: number): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  for (let round = 0; round < rounds; round += 1) {
    entries.push({ role: 'TOOL_CALLS', calls: [{ tool, input: {} }] });
    entries.push({ role: 'TOOL_RESULT', tool, output: [{ materialDocument: MATERIAL_DOCUMENTS[round] ?? '5000002001' }] });
  }
  return entries;
}

function selection(key: ModelCallKey, tools: ToolDescription[], transcript: TranscriptEntry[] = []): ToolSelectionRequest {
  return { key, task: 'Work on the close step.', tools, transcript, signal: new AbortController().signal };
}

const CLOSING_TOOLS = (): ToolDescription[] => toolsOf(closingAdvisorAgent);
const ACCRUALS_TOOLS = (): ToolDescription[] => toolsOf(accrualsAgent);

/** The six tool selection requests of steps 1 and 2, in call order (keys of MOCK_RUN_KEYS). */
function storylineRequests(): ToolSelectionRequest[] {
  return [
    selection({ consumer: 'CLOSING_ADVISOR', stepSeqNo: 1, callNo: 1 }, CLOSING_TOOLS()),
    selection({ consumer: 'CLOSING_ADVISOR', stepSeqNo: 1, callNo: 2 }, CLOSING_TOOLS(), transcriptOf('listClosingTasks', 1)),
    ...[0, 1, 2, 3].map((rounds) =>
      selection(
        { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: rounds + 1 },
        ACCRUALS_TOOLS(),
        transcriptOf('listUninvoicedReceipts', rounds),
      ),
    ),
  ];
}

function phrasing(): PhrasingRequest {
  return {
    key: { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 5 },
    instruction: 'State that the amount is above the auto-post limit.',
    placeholders: ['amount', 'limit'],
    signal: new AbortController().signal,
  };
}

/** Path and raw body of the request the live adapter sends for a model call, caught by a stand-in hub. */
async function sdkRequest(call: (adapter: OrchestrationModelAdapter) => Promise<unknown>): Promise<{ path: string; raw: string }> {
  const hub = await startHubStandIn({ replies: {} });
  try {
    await call(new OrchestrationModelAdapter({ ...MOCK_CONFIG }, hub.destination)).catch(() => undefined);
    const request = hub.requests[0];
    if (request === undefined) {
      throw new Error('The live adapter sent no request');
    }
    return { path: request.path, raw: request.raw };
  } finally {
    await hub.close();
  }
}

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

interface Sent {
  status: number;
  text: string;
  headers: Headers;
}

async function send(base: string, path: string, init: { method?: string; body?: string } = {}): Promise<Sent> {
  const response = await fetch(`${base}${path}`, {
    method: init.method ?? 'POST',
    headers: {
      'ai-resource-group': MOCK_CONFIG.resourceGroup,
      ...(init.body !== undefined && { 'content-type': 'application/json' }),
    },
    body: init.body,
  });
  return { status: response.status, text: await response.text(), headers: response.headers };
}

describe('mock model service (mock-model/server)', () => {
  let mock: MockModel;
  let completionPath: string;
  let requests: { path: string; raw: string }[];
  let answers: Sent[];
  let logged: string[];

  beforeAll(async () => {
    logged = captureLog('mock-model');
    mock = await startMockModel({ port: 0 });
    requests = [];
    for (const request of storylineRequests()) {
      requests.push(await sdkRequest((adapter) => adapter.selectTools(request)));
    }
    completionPath = requests[0]?.path ?? '';
    answers = [];
    for (const request of requests) {
      answers.push(await send(mock.url, request.path, { body: request.raw }));
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await mock.close();
  });

  it('listens on 127.0.0.1 only (F-10 AC-36, TEST-04)', () => {
    expect(new URL(mock.url).hostname).toBe('127.0.0.1');
  });

  it('answers the six requests of steps 1 and 2 with status 200 and JSON (F-10 AC-28)', () => {
    expect(answers.map((answer) => [answer.status, answer.headers.get('content-type')?.startsWith('application/json')])).toEqual(
      MOCK_RUN_KEYS.map(() => [200, true]),
    );
  });

  it('keys each request by consumer, step and call number: CLOSING_ADVISOR/1/1 to ACCRUALS/2/4 (F-10 AC-28)', () => {
    expect(mock.answers.slice(0, MOCK_RUN_KEYS.length).map((answer) => answer.key)).toEqual(MOCK_RUN_KEYS);
  });

  it('reports the token counts of its data file for each key (F-10 AC-30)', () => {
    const data = readMockData();
    const expected = MOCK_RUN_KEYS.map((key) => {
      const entry = data.tokens.find((token) => `${token.consumer}/${token.stepSeqNo}/${token.callNo}` === key);
      return { inputTokens: entry?.inputTokens, outputTokens: entry?.outputTokens };
    });
    expect(answers.map((answer) => usageOfAnswer(JSON.parse(answer.text)))).toEqual(expected);
  });

  it('reports the request ID mock-<consumer>-<step>-<call> (F-10 AC-28)', () => {
    expect(answers.map((answer) => asAnswer(JSON.parse(answer.text)).request_id)).toEqual(
      MOCK_RUN_KEYS.map((key) => `mock-${key.split('/').join('-')}`),
    );
  });

  it('names the requested model in every reply (F-10 AC-28)', () => {
    for (const answer of answers) {
      expect(asAnswer(JSON.parse(answer.text)).final_result?.model).toBe(MOCK_CONFIG.modelName);
    }
  });

  it('chooses in accruals call 2 buildAccrualEntry for the eight material documents in one batch, by reference (F-10 AC-28, R4)', () => {
    const inputs = toolInputsOf(JSON.parse(answers[3]?.text ?? '{}'));
    expect(inputs).toEqual(MATERIAL_DOCUMENTS.map((materialDocument) => ({ materialDocument })));
  });

  it('gives the same body for the same request sent twice (F-10 AC-31)', async () => {
    const again = await send(mock.url, completionPath, { body: requests[2]?.raw });
    expect(again.text).toBe(answers[2]?.text);
  });

  it('gives a second instance the same bodies for the same requests (F-10 AC-31)', async () => {
    const other = await startMockModel({ port: 0 });
    try {
      const texts: string[] = [];
      for (const request of requests) {
        texts.push((await send(other.url, request.path, { body: request.raw })).text);
      }
      expect(texts).toEqual(answers.map((answer) => answer.text));
    } finally {
      await other.close();
    }
  });

  it('answers a request with the intercompany tools with 404 and a plain error message, never a completion (F-10 AC-33, R7)', async () => {
    const request = await sdkRequest((adapter) =>
      adapter.selectTools(selection({ consumer: 'INTERCOMPANY', stepSeqNo: 3, callNo: 1 }, INTERCOMPANY_TOOLS)),
    );
    const answer = await send(mock.url, request.path, { body: request.raw });
    const body = asAnswer(JSON.parse(answer.text));
    expect(answer.status).toBe(404);
    expect(typeof body.error?.message === 'string' && body.error.message !== '').toBe(true);
    expect(body.final_result).toBeUndefined();
  });

  it('answers a phrasing request without tools with 404 (F-10 AC-33, R7)', async () => {
    const request = await sdkRequest((adapter) => adapter.phrase(phrasing()));
    const answer = await send(mock.url, request.path, { body: request.raw });
    expect([answer.status, asAnswer(JSON.parse(answer.text)).final_result]).toEqual([404, undefined]);
  });

  it('answers accruals call 5, which has no reply, with 404 (F-10 AC-33, R7)', async () => {
    const request = await sdkRequest((adapter) =>
      adapter.selectTools(
        selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 5 }, ACCRUALS_TOOLS(), transcriptOf('listUninvoicedReceipts', 4)),
      ),
    );
    const answer = await send(mock.url, request.path, { body: request.raw });
    expect([answer.status, asAnswer(JSON.parse(answer.text)).final_result]).toEqual([404, undefined]);
  });

  it('answers a body that is not JSON with 400 (F-10 AC-33, R7)', async () => {
    const answer = await send(mock.url, completionPath, { body: 'not json' });
    expect(answer.status).toBe(400);
    expect(String(asAnswer(JSON.parse(answer.text)).error?.message)).toMatch(/not a valid completion request/);
  });

  it('answers the body {} with 400 (F-10 AC-33, R7)', async () => {
    const answer = await send(mock.url, completionPath, { body: '{}' });
    expect(answer.status).toBe(400);
  });

  it('answers GET on the completion path with 405 and Allow: POST (F-10 AC-33)', async () => {
    const answer = await send(mock.url, completionPath, { method: 'GET' });
    expect([answer.status, answer.headers.get('allow')]).toEqual([405, 'POST']);
  });

  it('answers another path with 404 (F-10 AC-33)', async () => {
    const answer = await send(mock.url, '/v2/other', { body: requests[0]?.raw });
    expect(answer.status).toBe(404);
  });

  it('makes the live adapter reject an unknown consumer as a failed model call naming status 404 (F-10 AC-33, R7)', async () => {
    const adapter = new OrchestrationModelAdapter({ ...MOCK_CONFIG }, { url: mock.url });
    const failure = await failureOf(
      adapter.selectTools(selection({ consumer: 'INTERCOMPANY', stepSeqNo: 3, callNo: 1 }, INTERCOMPANY_TOOLS)),
    );
    expect(failure).toMatchObject({ text: { key: 'model.callFailed', args: ['404'] } });
  });

  it('gives the live adapter accruals call 1 as listUninvoicedReceipts with 820 input and 22 output tokens (F-10 AC-28, AC-30)', async () => {
    const adapter = new OrchestrationModelAdapter({ ...MOCK_CONFIG }, { url: mock.url });
    const response = await adapter.selectTools(selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1 }, ACCRUALS_TOOLS()));
    expect(response).toEqual({
      value: { kind: 'TOOL_CALLS', calls: [{ tool: 'listUninvoicedReceipts', input: {} }] },
      inputTokens: 820,
      outputTokens: 22,
    });
  });

  it('holds no SAP or Joule identity, e-mail address or credential in its replies (F-10 AC-34, R8)', () => {
    for (const answer of answers) {
      expect(answer.text).not.toMatch(FORBIDDEN_IDENTITY);
    }
  });

  it('holds no SAP or Joule identity, e-mail address or credential in its data file (F-10 AC-34, R8)', () => {
    expect(fs.readFileSync(MOCK_DATA_FILE, 'utf8')).not.toMatch(FORBIDDEN_IDENTITY);
  });

  it('writes one log line per request naming its key, with no SAP or Joule identity, e-mail address or credential (F-10 AC-34, R8)', () => {
    expect(MOCK_RUN_KEYS.every((key) => logged.some((line) => line.includes(key)))).toBe(true);
    expect(logged.filter((line) => FORBIDDEN_IDENTITY.test(line))).toEqual([]);
  });

  it('writes no request body into the log (F-10 AC-34, R8)', () => {
    expect(logged.filter((line) => line.includes('prompt_templating') || line.includes('listUninvoicedReceipts'))).toEqual([]);
  });
});

describe('startMockModel: data validated at start (plan, decision 11)', () => {
  it('refuses to start when a stored response has no token entry (F-10 AC-34)', async () => {
    const files = writeMockFiles({ dropTokens: ['ACCRUALS/2/3'] });
    try {
      await expect(startMockModel({ port: 0, responsesFile: files.responsesFile, dataFile: files.dataFile })).rejects.toBeDefined();
    } finally {
      files.remove();
    }
  });

  it('refuses to start when a token entry has no stored response (F-10 AC-34)', async () => {
    const files = writeMockFiles({ dropResponse: ['ACCRUALS/2/3'] });
    try {
      await expect(startMockModel({ port: 0, responsesFile: files.responsesFile, dataFile: files.dataFile })).rejects.toBeDefined();
    } finally {
      files.remove();
    }
  });
});
