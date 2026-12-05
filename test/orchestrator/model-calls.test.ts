import cds from '@sap/cds';
import { callPhrasing, callSelectTools } from '../../srv/orchestrator/model-calls';
import { runAgentStep } from '../../srv/orchestrator/step-runner';
import type { ModelCallKey, ToolSelectionRequest } from '../../srv/ports/model.port';
import {
  CLOSE_USER,
  advanceTime,
  captureLog,
  createPlannedRun,
  eventsBy,
  failedActivities,
  hasTextOf,
  hashOf,
  stepStatus,
  usageCalls,
  usageOf,
  useFakeClock,
} from '../helpers/agent-run';
import { NOW, createRun, traceEvents } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { readRows } from '../helpers/seed';
import { readReceipts, scriptedModel, throwingModel, toolCalls } from '../helpers/scripted-model';

const test = cds.test(ROOT);

const KEY: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 3 };

function selection(key: ModelCallKey = KEY, task = 'Post the accruals of the period.'): Omit<ToolSelectionRequest, 'signal'> {
  return { key, task, tools: [], transcript: [] };
}

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

async function allTraceEvents(): Promise<Row[]> {
  return readRows('closeworkspace.TraceEvents');
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('callSelectTools: prompt hash log (decision 4)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  it('writes one log entry per model call (F-05 AC-13)', async () => {
    const lines = captureLog('model');
    await callSelectTools(scriptedModel({ selections: { ACCRUALS: [readReceipts()] } }), selection(), runId, 15_000);
    expect(lines.filter((line) => hashOf(line) !== undefined)).toHaveLength(1);
  });

  it('logs agent, step number, call number and a 64-character hex prompt hash (F-05 AC-13)', async () => {
    const lines = captureLog('model');
    await callSelectTools(scriptedModel({ selections: { ACCRUALS: [readReceipts()] } }), selection(), runId, 15_000);
    const line = lines.find((entry) => hashOf(entry) !== undefined) ?? '';
    expect(line).toContain('ACCRUALS');
    expect(line).toMatch(/\b2\b/);
    expect(line).toMatch(/\b3\b/);
  });

  it('logs the same hash for the same request twice (F-05 AC-13)', async () => {
    const lines = captureLog('model');
    const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true });
    await callSelectTools(model, selection(), runId, 15_000);
    await callSelectTools(model, selection(), runId, 15_000);
    const hashes = lines.map(hashOf).filter((hash) => hash !== undefined);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).toBe(hashes[1]);
  });

  it('logs another hash for another prompt (F-05 AC-13)', async () => {
    const lines = captureLog('model');
    const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true });
    await callSelectTools(model, selection(KEY, 'Post the accruals of the period.'), runId, 15_000);
    await callSelectTools(model, selection(KEY, 'Read the closing task list.'), runId, 15_000);
    const hashes = lines.map(hashOf).filter((hash) => hash !== undefined);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
  });

  it('does not let the key select the hash: the same prompt under another call number gives the same hash (F-05 AC-13)', async () => {
    const lines = captureLog('model');
    const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true });
    await callSelectTools(model, selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1 }), runId, 15_000);
    await callSelectTools(model, selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 2 }), runId, 15_000);
    const hashes = lines.map(hashOf).filter((hash) => hash !== undefined);
    expect(hashes[0]).toBe(hashes[1]);
  });
});

describe('callSelectTools: usage counts (decision 6)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true });
    for (let call = 1; call <= 3; call++) {
      await callSelectTools(model, selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: call }), runId, 15_000);
    }
  });

  it('keeps one usage row for the run and consumer ACCRUALS (F-05 AC-32)', async () => {
    expect((await usageOf(runId)).filter((row) => row.consumer === 'ACCRUALS')).toHaveLength(1);
  });

  it('counts 3 calls for three answered calls (F-05 AC-32)', async () => {
    expect(await usageCalls(runId, 'ACCRUALS')).toBe(3);
  });

  it('counts 0 input and 0 output tokens in scripted mode (F-05 AC-32)', async () => {
    const row = (await usageOf(runId)).find((entry) => entry.consumer === 'ACCRUALS');
    expect([Number(row?.inputTokens), Number(row?.outputTokens)]).toEqual([0, 0]);
  });

  it('does not count a call that returns no response (F-05 AC-32, R7)', async () => {
    await failureOf(callSelectTools(throwingModel(), selection({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 4 }), runId, 15_000));
    expect(await usageCalls(runId, 'ACCRUALS')).toBe(3);
  });

  it('writes no trace event for a model call (F-05 AC-32)', async () => {
    expect(await traceEvents(runId)).toEqual([]);
  });
});

describe('callPhrasing: number check (architecture 5.4)', () => {
  const values = { amount: '48,200.00', limit: '25,000.00' };
  const key: ModelCallKey = { consumer: 'CONVERSATION', stepSeqNo: 0, callNo: 1 };
  const instruction = 'Say that the amount of the proposal is above the auto-post limit.';
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  it('returns "48,200.00 EUR is above 25,000.00 EUR" for the placeholders amount and limit (F-05 AC-25, R4, R13)', async () => {
    const model = scriptedModel({ texts: ['{amount} EUR is above {limit} EUR'] });
    expect(await callPhrasing(model, { key, instruction }, values, runId)).toBe('48,200.00 EUR is above 25,000.00 EUR');
  });

  it('rejects "48,300.00 EUR is above the limit" as a failed call (F-05 AC-25, R4, R13)', async () => {
    const model = scriptedModel({ texts: ['48,300.00 EUR is above the limit'] });
    const failure = await failureOf(callPhrasing(model, { key, instruction }, values, runId));
    expect(failure).toMatchObject({ text: { key: 'model.numberCheckFailed' } });
  });

  it('rejects "Held on 2026-11-02" as a failed call (F-05 AC-25, R4, R13)', async () => {
    const model = scriptedModel({ texts: ['Held on 2026-11-02'] });
    const failure = await failureOf(callPhrasing(model, { key, instruction }, values, runId));
    expect(failure).toMatchObject({ text: { key: 'model.numberCheckFailed' } });
  });

  it('sends the placeholder names, never their values, to the model (F-05 AC-25, R4)', async () => {
    const model = scriptedModel({ texts: ['{amount} EUR is above {limit} EUR'] });
    await callPhrasing(model, { key, instruction }, values, runId);
    const sent = JSON.stringify(model.calls[0]?.request, (name, value: unknown) => (name === 'signal' ? undefined : value));
    expect(sent).toContain('amount');
    expect(sent).not.toContain('48,200.00');
    expect(sent).not.toContain('25,000.00');
  });

  it('writes no trace event for the rejections (F-05 AC-25, R13)', async () => {
    const before = (await allTraceEvents()).length;
    const model = scriptedModel({ texts: ['48,300.00 EUR is above the limit', 'Held on 2026-11-02'] });
    await failureOf(callPhrasing(model, { key, instruction }, values, runId));
    await failureOf(callPhrasing(model, { key, instruction }, values, runId));
    expect((await allTraceEvents()).length).toBe(before);
  });
});

describe('model call timeout: closing advisor step with a 16-second answer (architecture 7.6)', () => {
  let runId: string;
  let statusAt14s: string;
  let statusAt15s: string;
  let modelCalls: number;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    useFakeClock();
    try {
      const model = scriptedModel({
        selections: { CLOSING_ADVISOR: [toolCalls({ tool: 'listClosingTasks', input: {} })] },
        delayMs: 16_000,
      });
      const done = runAgentStep({ runId, seqNo: 1, model, now: () => NOW });
      await advanceTime(14_000);
      statusAt14s = await stepStatus(runId, 1);
      await advanceTime(1_500);
      statusAt15s = await stepStatus(runId, 1);
      await advanceTime(3_000);
      await done;
      modelCalls = model.calls.length;
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps step 1 IN_PROGRESS before 15 seconds have passed (F-05 AC-19, R7)', () => {
    expect(statusAt14s).toBe('IN_PROGRESS');
  });

  it('cancels the call at 15 seconds and ends step 1 FAILED (F-05 AC-19, R7)', () => {
    expect(statusAt15s).toBe('FAILED');
  });

  it('makes no second model call after the timeout (F-05 AC-19, R7)', () => {
    expect(modelCalls).toBe(1);
  });

  it('writes one FAILED activity entry with the timeout text (F-05 AC-19, R7)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.timeout')).toBe(true);
    expect(String(failed[0]?.text)).toMatch(/\b15\b/);
  });

  it('writes no trace event for the timeout (F-05 AC-19, R7)', async () => {
    expect(await eventsBy(runId, CLOSE_USER)).toEqual([]);
  });

  it('does not count the timed-out call as model usage (F-05 AC-32)', async () => {
    expect(await usageCalls(runId, 'CLOSING_ADVISOR')).toBe(0);
  });
});
