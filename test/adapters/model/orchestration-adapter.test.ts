import cds from '@sap/cds';
import { z } from 'zod';
import { OrchestrationModelAdapter } from '../../../srv/adapters/model/orchestration.adapter';
import { accrualsAgent } from '../../../srv/agents/accruals/accruals.agent';
import { callPhrasing } from '../../../srv/orchestrator/model-calls';
import type {
  ClassificationRequest,
  ModelCallKey,
  PhrasingRequest,
  ToolDescription,
  ToolSelectionRequest,
  TranscriptEntry,
} from '../../../srv/ports/model.port';
import { STORYLINE_GOAL } from '../../fixtures/classification-phrasings';
import { EMAIL_PATTERN, TIMESTAMP_PATTERN, UUID_PATTERN } from '../../helpers/conversation';
import { createRun } from '../../helpers/close-run';
import { unusedLocalUrl } from '../../helpers/http-stand-in';
import type { HubRequest, HubStandIn } from '../../helpers/hub-stand-in';
import {
  AC7_TOKENS,
  HUB_CONFIG,
  classifyReply,
  finalReply,
  hangReply,
  httpErrorReply,
  inputFilteredReply,
  malformedReply,
  messagesOf,
  modulesOf,
  outputFilteredReply,
  startHubStandIn,
  stringsOf,
  textReply,
  toolCallsReply,
  toolNamesOf,
} from '../../helpers/hub-stand-in';
import { ROOT } from '../../helpers/model';
import { MATERIAL_DOCUMENTS, MESSAGE_INTENTS } from '../../helpers/scripted-model';

const test = cds.test(ROOT);

const ACCRUALS_CALL_1: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1 };
const PHRASING_KEY: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 5 };

/** The accruals tools as the agent loop describes them to the model (F-05). */
function accrualsTools(): ToolDescription[] {
  return accrualsAgent.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.input) as Record<string, unknown>,
  }));
}

/** The JSON schema of a tool without its `$schema` key, as the plan sends it to the hub. */
function parametersOf(tool: ToolDescription): Record<string, unknown> {
  const { $schema: _schema, ...parameters } = tool.inputSchema;
  return parameters;
}

/** Call 2 of the accruals step: after the read of the receipts, with its result in the transcript. */
const TRANSCRIPT: TranscriptEntry[] = [
  { role: 'TOOL_CALLS', calls: [{ tool: 'listUninvoicedReceipts', input: {} }] },
  {
    role: 'TOOL_RESULT',
    tool: 'listUninvoicedReceipts',
    output: [{ purchaseOrder: '4500001001', materialDocument: '5000002001', supplierName: 'Demo Supplier 01', description: 'Services' }],
  },
];

function selection(signal: AbortSignal = new AbortController().signal, transcript: TranscriptEntry[] = []): ToolSelectionRequest {
  return { key: ACCRUALS_CALL_1, task: accrualsAgent.task, tools: accrualsTools(), transcript, signal };
}

function phrasing(): PhrasingRequest {
  return {
    key: PHRASING_KEY,
    instruction: 'State that the amount is above the auto-post limit.',
    placeholders: ['amount', 'limit'],
    signal: new AbortController().signal,
  };
}

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

function adapterOn(hub: HubStandIn): OrchestrationModelAdapter {
  return new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
}

describe('OrchestrationModelAdapter: the tool selection request (architecture 5.4, 10; Q2, Q9)', () => {
  let hub: HubStandIn;
  let request: HubRequest | undefined;

  beforeAll(async () => {
    hub = await startHubStandIn({ replies: { ACCRUALS: [toolCallsReply({ tool: 'listUninvoicedReceipts', input: {} })] } });
    await adapterOn(hub).selectTools(selection(undefined, TRANSCRIPT));
    request = hub.requests[0];
  });

  afterAll(async () => {
    await hub.close();
  });

  it('sends exactly one request to the hub for one tool selection (F-10 AC-6)', () => {
    expect(hub.requests).toHaveLength(1);
  });

  it('posts to the completion endpoint of the configured deployment (F-10 AC-6)', () => {
    expect(request?.method).toBe('POST');
    expect(request?.path).toContain(`/inference/deployments/${HUB_CONFIG.deploymentId}/`);
    expect(request?.path).toMatch(/\/completion$/);
  });

  it('names the configured resource group (F-10 AC-6)', () => {
    expect(request?.headers['ai-resource-group']).toBe(HUB_CONFIG.resourceGroup);
  });

  it('names the configured model with temperature 0 (F-10 AC-6)', () => {
    const model = modulesOf(request?.body ?? {}).prompt_templating?.model;
    expect(model?.name).toBe(HUB_CONFIG.modelName);
    expect(model?.params?.temperature).toBe(0);
  });

  it('switches input and output filtering on (F-10 AC-6, R8)', () => {
    const filtering = modulesOf(request?.body ?? {}).filtering;
    expect(filtering?.input?.filters?.length ?? 0).toBeGreaterThan(0);
    expect(filtering?.output?.filters?.length ?? 0).toBeGreaterThan(0);
  });

  it('offers listUninvoicedReceipts, buildAccrualEntry and requestPosting as function tools (F-10 AC-6)', () => {
    expect(toolNamesOf(request?.body ?? {})).toEqual(['listUninvoicedReceipts', 'buildAccrualEntry', 'requestPosting']);
  });

  it('gives each tool its JSON schema as parameters, strict (F-10 AC-6, R4)', () => {
    const tools = modulesOf(request?.body ?? {}).prompt_templating?.prompt?.tools ?? [];
    expect(
      tools.map((tool) => ({
        type: tool.type,
        name: tool.function.name,
        parameters: tool.function.parameters,
        strict: tool.function.strict,
      })),
    ).toEqual(accrualsTools().map((tool) => ({ type: 'function', name: tool.name, parameters: parametersOf(tool), strict: true })));
  });

  it('sends the agent task as a system message (F-10 AC-6)', () => {
    const system = messagesOf(request?.body ?? {}).filter((message) => message.role === 'system');
    expect(system.map((message) => stringsOf(message.content)).join('\n')).toContain(accrualsAgent.task);
  });

  it('sends the earlier tool call as an assistant tool call and its result as a tool message with the same ID (F-10 AC-6)', () => {
    const messages = messagesOf(request?.body ?? {});
    const callIds = messages.flatMap((message) => (message.role === 'assistant' ? (message.tool_calls ?? []) : [])).map((call) => call.id);
    const answered = messages.filter((message) => message.role === 'tool').map((message) => message.tool_call_id);
    expect(callIds).toHaveLength(1);
    expect(answered).toEqual(callIds);
  });

  it('sends the model view of the tool result, the material document 5000002001 (F-10 AC-6, R8)', () => {
    const tool = messagesOf(request?.body ?? {}).find((message) => message.role === 'tool');
    expect(stringsOf(tool?.content)).toContain('5000002001');
  });

  it('sends no placeholder values (F-10 AC-6, R4)', () => {
    expect(Object.keys(request?.body.placeholder_values ?? {})).toEqual([]);
  });
});

describe('OrchestrationModelAdapter: the phrasing request (architecture 5.4; R4)', () => {
  let hub: HubStandIn;
  let request: HubRequest | undefined;

  beforeAll(async () => {
    hub = await startHubStandIn({ replies: { PHRASING: [textReply('{amount} EUR is above {limit} EUR')] } });
    await adapterOn(hub).phrase(phrasing());
    request = hub.requests[0];
  });

  afterAll(async () => {
    await hub.close();
  });

  it('offers no tools (F-10 AC-6)', () => {
    expect(toolNamesOf(request?.body ?? {})).toEqual([]);
  });

  it('names the configured model with temperature 0 (F-10 AC-6)', () => {
    const model = modulesOf(request?.body ?? {}).prompt_templating?.model;
    expect([model?.name, model?.params?.temperature]).toEqual([HUB_CONFIG.modelName, 0]);
  });

  it('switches input and output filtering on (F-10 AC-6, R8)', () => {
    const filtering = modulesOf(request?.body ?? {}).filtering;
    expect([filtering?.input?.filters?.length ?? 0, filtering?.output?.filters?.length ?? 0].map((count) => count > 0)).toEqual([
      true,
      true,
    ]);
  });

  it('sends the instruction and the placeholder names amount and limit (F-10 AC-6, R4)', () => {
    const sent = stringsOf(messagesOf(request?.body ?? {}));
    expect(sent).toContain('State that the amount is above the auto-post limit.');
    expect(sent).toMatch(/\bamount\b/);
    expect(sent).toMatch(/\blimit\b/);
  });

  it('sends no placeholder values (F-10 AC-6, R4)', () => {
    expect(Object.keys(request?.body.placeholder_values ?? {})).toEqual([]);
  });
});

describe('OrchestrationModelAdapter: the answer (architecture 5.4; F-05 decision 6)', () => {
  let hub: HubStandIn;

  beforeAll(async () => {
    hub = await startHubStandIn({
      replies: {
        ACCRUALS: [
          toolCallsReply(...MATERIAL_DOCUMENTS.map((materialDocument) => ({ tool: 'buildAccrualEntry', input: { materialDocument } }))),
          finalReply(),
        ],
        PHRASING: [textReply('{amount} EUR is above {limit} EUR')],
      },
      tokens: { input: 1200, output: 85 },
    });
  });

  afterAll(async () => {
    await hub.close();
  });

  it('returns several tool calls of one reply as one TOOL_CALLS selection with their parsed inputs and the reported tokens (F-10 AC-5, AC-7, R4)', async () => {
    const response = await adapterOn(hub).selectTools(selection());
    expect(response).toEqual({
      value: {
        kind: 'TOOL_CALLS',
        calls: MATERIAL_DOCUMENTS.map((materialDocument) => ({ tool: 'buildAccrualEntry', input: { materialDocument } })),
      },
      inputTokens: 1200,
      outputTokens: 85,
    });
  });

  it('returns a reply without tool calls as FINAL (F-10 AC-5)', async () => {
    const response = await adapterOn(hub).selectTools(selection());
    expect(response.value).toEqual({ kind: 'FINAL' });
  });

  it('returns the phrased text with its placeholders unresolved, and the tokens the hub reports: 1,200 and 85 (F-10 AC-7, AC-13, R4)', async () => {
    const response = await adapterOn(hub).phrase(phrasing());
    expect(response).toEqual({ value: '{amount} EUR is above {limit} EUR', inputTokens: 1200, outputTokens: 85 });
  });
});

describe('OrchestrationModelAdapter: failed calls (R7; architecture 7.6; Q5)', () => {
  it('rejects an HTTP 500 of the hub as a failed model call naming status 500 (F-10 AC-8, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [httpErrorReply(500)] } });
    try {
      const failure = await failureOf(adapterOn(hub).selectTools(selection()));
      expect(failure).toMatchObject({ text: { key: 'model.callFailed', args: ['500'] } });
    } finally {
      await hub.close();
    }
  });

  it('sends one request only for an HTTP 500: no retry (F-10 AC-8, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [httpErrorReply(500), finalReply()] } });
    try {
      await failureOf(adapterOn(hub).selectTools(selection()));
      expect(hub.requests).toHaveLength(1);
    } finally {
      await hub.close();
    }
  });

  it('rejects a network error as the model service being unreachable (F-10 AC-8, AC-32, R7)', async () => {
    const adapter = new OrchestrationModelAdapter({ ...HUB_CONFIG }, { url: await unusedLocalUrl() });
    const failure = await failureOf(adapter.selectTools(selection()));
    expect(failure).toMatchObject({ text: { key: 'model.serviceUnreachable', args: [] } });
  });

  it('rejects a reply blocked by the output filter as filtered (F-10 AC-10, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [outputFilteredReply()] } });
    try {
      const failure = await failureOf(adapterOn(hub).selectTools(selection()));
      expect(failure).toMatchObject({ text: { key: 'model.replyFiltered', args: [] } });
    } finally {
      await hub.close();
    }
  });

  it('rejects a prompt blocked by the input filter as a blocked request (F-10 AC-10, F-11 AC-16, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [inputFilteredReply()] } });
    try {
      const failure = await failureOf(adapterOn(hub).selectTools(selection()));
      expect(failure).toMatchObject({ text: { key: 'model.requestBlocked', args: [] } });
    } finally {
      await hub.close();
    }
  });

  it('rejects a phrasing blocked by the output filter as filtered (F-10 AC-10, R7)', async () => {
    const hub = await startHubStandIn({ replies: { PHRASING: [outputFilteredReply()] } });
    try {
      const failure = await failureOf(adapterOn(hub).phrase(phrasing()));
      expect(failure).toMatchObject({ text: { key: 'model.replyFiltered', args: [] } });
    } finally {
      await hub.close();
    }
  });

  it('rejects tool calls whose arguments are not valid JSON as an invalid answer (F-10 AC-11, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [malformedReply('buildAccrualEntry')] } });
    try {
      const failure = await failureOf(adapterOn(hub).selectTools(selection()));
      expect(failure).toMatchObject({ text: { key: 'model.answerInvalid', args: [] } });
    } finally {
      await hub.close();
    }
  });

  it('stops waiting for a hanging hub when the abort signal fires (F-10 AC-9, R7)', async () => {
    const hub = await startHubStandIn({ replies: { ACCRUALS: [hangReply()] } });
    try {
      const controller = new AbortController();
      const pending = failureOf(adapterOn(hub).selectTools(selection(controller.signal)));
      setTimeout(() => controller.abort(), 100);
      const outcome = await Promise.race([
        pending.then(() => 'rejected'),
        new Promise((resolve) => setTimeout(() => resolve('still waiting'), 5_000)),
      ]);
      expect(outcome).toBe('rejected');
    } finally {
      await hub.close();
    }
  });
});

describe('callPhrasing through the live adapter (architecture 5.4; R4, R13)', () => {
  const VALUES = { amount: '48,200.00', limit: '25,000.00' };
  let hub: HubStandIn;
  let runId: string;
  let phrased: unknown;
  let rejected: unknown;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    hub = await startHubStandIn({
      replies: { PHRASING: [textReply('{amount} EUR is above {limit} EUR'), textReply('48,300.00 EUR is above the limit')] },
    });
    const adapter = adapterOn(hub);
    const request = { key: PHRASING_KEY, instruction: 'State that the amount is above the auto-post limit.' };
    phrased = await callPhrasing(adapter, request, VALUES, runId);
    rejected = await failureOf(callPhrasing(adapter, request, VALUES, runId));
  });

  afterAll(async () => {
    await hub.close();
  });

  it('fills the placeholders of the reply in code: 48,200.00 EUR is above 25,000.00 EUR (F-10 AC-13, R4, R13)', () => {
    expect(phrased).toBe('48,200.00 EUR is above 25,000.00 EUR');
  });

  it('rejects a reply with the figure 48,300.00 that is not in the input data (F-10 AC-13, R13)', () => {
    expect(rejected).toMatchObject({ text: { key: 'model.numberCheckFailed' } });
  });

  it('sends neither 48,200.00 nor 25,000.00 to the hub (F-10 AC-13, R4)', () => {
    expect(hub.requests).toHaveLength(2);
    for (const request of hub.requests) {
      expect(request.raw).not.toMatch(/48,?200(\.00)?|25,?000(\.00)?/);
    }
  });
});

const CONVERSATION_KEY: ModelCallKey = { consumer: 'CONVERSATION', stepSeqNo: 1, callNo: 1 };

function classification(text: string = STORYLINE_GOAL, signal: AbortSignal = new AbortController().signal): ClassificationRequest {
  return { key: CONVERSATION_KEY, text, intents: [...MESSAGE_INTENTS], signal };
}

/** Classifies once against a stand-in hub with the given replies and returns the outcome and the requests. */
async function classifyOn(
  replies: Parameters<typeof startHubStandIn>[0]['replies'],
): Promise<{ result: unknown; failure: unknown; requests: HubRequest[] }> {
  const hub = await startHubStandIn({ replies });
  try {
    const outcome = await adapterOn(hub)
      .classify(classification())
      .then(
        (result) => ({ result, failure: undefined }),
        (failure: unknown) => ({ result: undefined, failure }),
      );
    return { ...outcome, requests: [...hub.requests] };
  } finally {
    await hub.close();
  }
}

/** The first tool of a classification request: its strict flag, parameter names and sorted intent enum. */
function classificationTool(request: HubRequest | undefined): { strict: unknown; parameterNames: string[]; intentEnum: unknown[] } {
  const tool = modulesOf(request?.body ?? {}).prompt_templating?.prompt?.tools?.[0];
  const properties = (tool?.function.parameters as { properties?: Record<string, { enum?: unknown[] }> } | undefined)?.properties ?? {};
  return {
    strict: tool?.function.strict,
    parameterNames: Object.keys(properties),
    intentEnum: [...(properties.intent?.enum ?? [])].sort(),
  };
}

describe('OrchestrationModelAdapter.classify: the classification request (INT-01 plan, live request shape; R8)', () => {
  let request: HubRequest | undefined;

  beforeAll(async () => {
    const { requests } = await classifyOn({ CONVERSATION: [classifyReply('START_CLOSE_RUN')] });
    request = requests[0];
  });

  it('posts to the completion endpoint of the configured deployment with the configured resource group (INT-01 AC-5)', () => {
    expect([request?.path.includes(`/inference/deployments/${HUB_CONFIG.deploymentId}/`), request?.headers['ai-resource-group']]).toEqual([
      true,
      HUB_CONFIG.resourceGroup,
    ]);
  });

  it('offers exactly one function tool, classifyMessage (INT-01 plan, Q2)', () => {
    expect(toolNamesOf(request?.body ?? {})).toEqual(['classifyMessage']);
  });

  it('gives classifyMessage one strict parameter intent whose enum is the eight message intents (INT-01 AC-18, Q2, R4)', () => {
    const tool = classificationTool(request);
    expect([tool.strict, tool.parameterNames, tool.intentEnum]).toEqual([true, ['intent'], [...MESSAGE_INTENTS].sort()]);
  });

  it('sends the typed text as the user message (INT-01 AC-28)', () => {
    const userMessages = messagesOf(request?.body ?? {}).filter((message) => message.role === 'user');
    expect(userMessages.map((message) => stringsOf(message.content))).toEqual([STORYLINE_GOAL]);
  });

  it('switches input and output filtering on (INT-01 AC-28, R8)', () => {
    const filtering = modulesOf(request?.body ?? {}).filtering;
    expect([(filtering?.input?.filters?.length ?? 0) > 0, (filtering?.output?.filters?.length ?? 0) > 0]).toEqual([true, true]);
  });

  it('sends no UUID, no e-mail address and no time stamp (INT-01 AC-28, R8)', () => {
    expect(request).toBeDefined();
    const sent = request?.raw ?? '';
    expect([UUID_PATTERN.test(sent), EMAIL_PATTERN.test(sent), TIMESTAMP_PATTERN.test(sent)]).toEqual([false, false, false]);
  });

  it('sends no user, permission snapshot or run (INT-01 AC-28, R8)', () => {
    expect(request).toBeDefined();
    expect(request?.raw ?? '').not.toMatch(/controller|authSnapshot|companyCodes|permission|run_?ID/i);
  });

  it('sends no placeholder values (INT-01 AC-28, R4)', () => {
    expect(request).toBeDefined();
    expect(request?.body.placeholder_values ?? {}).toEqual({});
  });
});

describe('OrchestrationModelAdapter.classify: the answer (INT-01 Q2; R4, R7, R13)', () => {
  it('returns the intent of the classifyMessage call (INT-01 AC-5)', async () => {
    const { result } = await classifyOn({ CONVERSATION: [classifyReply('OUT_OF_SCOPE')] });
    expect((result as { value?: unknown } | undefined)?.value).toBe('OUT_OF_SCOPE');
  });

  it('returns the token counts the hub reports: 1,200 and 85 (INT-01 AC-5, R13)', async () => {
    const { result } = await classifyOn({ CONVERSATION: [classifyReply('START_CLOSE_RUN')] });
    expect(result).toMatchObject({ inputTokens: AC7_TOKENS.input, outputTokens: AC7_TOKENS.output });
  });

  it('sends one request per classification (INT-01 AC-16)', async () => {
    const { requests } = await classifyOn({ CONVERSATION: [classifyReply('START_CLOSE_RUN'), classifyReply('START_CLOSE_RUN')] });
    expect(requests).toHaveLength(1);
  });

  it('rejects an intent outside the list as an invalid answer (INT-01 AC-18, R7)', async () => {
    const { failure, requests } = await classifyOn({ CONVERSATION: [classifyReply('BOOK_FLIGHT')] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.answerInvalid' } }, 1]);
  });

  it('rejects classifyMessage arguments that are not valid JSON as an invalid answer (INT-01 AC-18, R7)', async () => {
    const { failure, requests } = await classifyOn({ CONVERSATION: [malformedReply('classifyMessage', '{"intent": "START_CLOSE_RUN"')] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.answerInvalid' } }, 1]);
  });

  it('rejects a text answer without a tool call as an invalid answer (INT-01 AC-18, R7)', async () => {
    const { failure, requests } = await classifyOn({ CONVERSATION: [textReply('START_CLOSE_RUN')] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.answerInvalid' } }, 1]);
  });

  it('rejects two classifyMessage calls in one answer as an invalid answer (INT-01 AC-18, R7)', async () => {
    const twoCalls = toolCallsReply(
      { tool: 'classifyMessage', input: { intent: 'START_CLOSE_RUN' } },
      { tool: 'classifyMessage', input: { intent: 'OUT_OF_SCOPE' } },
    );
    const { failure, requests } = await classifyOn({ CONVERSATION: [twoCalls] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.answerInvalid' } }, 1]);
  });

  it('rejects a call of another tool as an invalid answer (INT-01 AC-18, R7)', async () => {
    const otherTool = toolCallsReply({ tool: 'requestPosting', input: { intent: 'START_CLOSE_RUN' } });
    const { failure, requests } = await classifyOn({ CONVERSATION: [otherTool] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.answerInvalid' } }, 1]);
  });

  it('rejects an HTTP 500 as a failed model call naming status 500, with one request: no retry (INT-01 AC-16, R7)', async () => {
    const { failure, requests } = await classifyOn({ CONVERSATION: [httpErrorReply(500), classifyReply('START_CLOSE_RUN')] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.callFailed', args: ['500'] } }, 1]);
  });

  it('rejects a network error as the model service being unreachable (INT-01 AC-19, R7)', async () => {
    const adapter = new OrchestrationModelAdapter({ ...HUB_CONFIG }, { url: await unusedLocalUrl() });
    expect(await failureOf(adapter.classify(classification()))).toMatchObject({ text: { key: 'model.serviceUnreachable' } });
  });

  it('rejects a reply blocked by the output filter as filtered (INT-01 AC-19, R7)', async () => {
    const { failure, requests } = await classifyOn({ CONVERSATION: [outputFilteredReply()] });
    expect([failure, requests.length]).toMatchObject([{ text: { key: 'model.replyFiltered' } }, 1]);
  });

  it('stops waiting for a hanging hub when the abort signal fires (INT-01 AC-17, R7)', async () => {
    const hub = await startHubStandIn({ replies: { CONVERSATION: [hangReply()] } });
    try {
      const controller = new AbortController();
      const pending = failureOf(adapterOn(hub).classify(classification(STORYLINE_GOAL, controller.signal)));
      setTimeout(() => controller.abort(), 50);
      expect(await pending).toMatchObject({ text: { key: 'model.callFailed' } });
    } finally {
      await hub.close();
    }
  });
});
