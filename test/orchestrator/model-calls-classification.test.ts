import cds from '@sap/cds';
import { callClassification } from '../../srv/orchestrator/model-calls';
import { countModelCall } from '../../srv/orchestrator/model-usage';
import { STORYLINE_GOAL } from '../fixtures/classification-phrasings';
import { advanceTime, captureLog, hashOf, useFakeClock } from '../helpers/agent-run';
import { usageSnapshot } from '../helpers/conversation';
import { ROOT } from '../helpers/model';
import { readRows } from '../helpers/seed';
import { MESSAGE_INTENTS, scriptedModel } from '../helpers/scripted-model';

const test = cds.test(ROOT);

/**
 * INT-01 plan task 8: the classification call of the conversation goes through model-calls like every model call
 * (architecture 5.4, 7.6): key CONVERSATION/1/1, prompt hash logged, cancelled after its time limit, the answer
 * checked to be one of the eight intents. It does not count; the handler counts it with or without a run (Q6).
 */
const TIMEOUT_MS = 15_000;

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('callClassification (INT-01 plan task 8; architecture 5.4)', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  it('asks the port once with key CONVERSATION/1/1, the given text and the eight intents (INT-01 AC-28, R8)', async () => {
    const model = scriptedModel({ intents: ['START_CLOSE_RUN'] });
    await callClassification(model, STORYLINE_GOAL, TIMEOUT_MS);
    const request = model.calls[0]?.request as { key?: unknown; text?: unknown; intents?: unknown } | undefined;
    expect([model.calls.length, request?.key, request?.text, request?.intents]).toEqual([
      1,
      { consumer: 'CONVERSATION', stepSeqNo: 1, callNo: 1 },
      STORYLINE_GOAL,
      MESSAGE_INTENTS,
    ]);
  });

  it('passes nothing to the port but key, text, intents and the abort signal (INT-01 AC-28, R8)', async () => {
    const model = scriptedModel({ intents: ['START_CLOSE_RUN'] });
    await callClassification(model, STORYLINE_GOAL, TIMEOUT_MS);
    expect(Object.keys(model.calls[0]?.request ?? {}).sort()).toEqual(['intents', 'key', 'signal', 'text']);
  });

  it('returns the intent and the token counts of the port (INT-01 AC-5, R13)', async () => {
    const model = scriptedModel({ intents: ['OUT_OF_SCOPE'], tokens: { input: 310, output: 7 } });
    expect(await callClassification(model, 'Write me a poem', TIMEOUT_MS)).toEqual({
      value: 'OUT_OF_SCOPE',
      inputTokens: 310,
      outputTokens: 7,
    });
  });

  it('rejects an answer outside the eight intents as an invalid answer (INT-01 AC-18, R7)', async () => {
    const failure = await failureOf(callClassification(scriptedModel({ intents: ['BOOK_FLIGHT'] }), STORYLINE_GOAL, TIMEOUT_MS));
    expect(failure).toMatchObject({ text: { key: 'model.answerInvalid' } });
  });

  it('rejects an answer that carries values besides the intent as an invalid answer (INT-01 AC-14, AC-18, R4)', async () => {
    const answer = { intent: 'START_CLOSE_RUN', companyCode: '1710', fiscalPeriod: '11/2026' };
    const failure = await failureOf(callClassification(scriptedModel({ intents: [answer] }), STORYLINE_GOAL, TIMEOUT_MS));
    expect(failure).toMatchObject({ text: { key: 'model.answerInvalid' } });
  });

  it('passes on a failure of the port with its text (INT-01 AC-16, R7)', async () => {
    const failing = scriptedModel();
    failing.classify = () => Promise.reject(Object.assign(new Error('500'), { text: { key: 'model.callFailed', args: ['500'] } }));
    const failure = await failureOf(callClassification(failing, STORYLINE_GOAL, TIMEOUT_MS));
    expect(failure).toMatchObject({ text: { key: 'model.callFailed', args: ['500'] } });
  });

  it('logs one prompt hash for the call, naming CONVERSATION (INT-01 AC-5; architecture 5.4)', async () => {
    const lines = captureLog('model');
    await callClassification(scriptedModel({ intents: ['START_CLOSE_RUN'] }), STORYLINE_GOAL, TIMEOUT_MS);
    const hashed = lines.filter((line) => hashOf(line) !== undefined);
    expect([hashed.length, hashed[0]?.includes('CONVERSATION')]).toEqual([1, true]);
  });

  it('logs no typed text (INT-01 AC-28, R8)', async () => {
    const lines = captureLog('model');
    await callClassification(scriptedModel({ intents: ['START_CLOSE_RUN'] }), STORYLINE_GOAL, TIMEOUT_MS);
    expect(lines.filter((line) => line.includes('show me what is blocking'))).toEqual([]);
  });

  it('counts nothing: the handler counts the call (INT-01 Q6, R13)', async () => {
    const before = await usageSnapshot();
    await callClassification(scriptedModel({ intents: ['START_CLOSE_RUN'], tokens: { input: 5, output: 1 } }), STORYLINE_GOAL, TIMEOUT_MS);
    expect(await usageSnapshot()).toBe(before);
  });
});

describe('callClassification with an answer after 16 seconds (INT-01 AC-17, R7)', () => {
  let settledAt14s: boolean;
  let failure: unknown;

  beforeAll(async () => {
    useFakeClock();
    try {
      let settled = false;
      const call = failureOf(
        callClassification(scriptedModel({ intents: ['START_CLOSE_RUN'], delayMs: 16_000 }), STORYLINE_GOAL, TIMEOUT_MS),
      ).then((result) => {
        settled = true;
        return result;
      });
      await advanceTime(14_000);
      settledAt14s = settled;
      await advanceTime(1_500);
      failure = await call;
    } finally {
      jest.useRealTimers();
    }
  });

  it('is still waiting after 14 seconds (INT-01 AC-17, R7)', () => {
    expect(settledAt14s).toBe(false);
  });

  it('is cancelled at 15 seconds as the model not answering in time (INT-01 AC-17, R7)', () => {
    expect(failure).toMatchObject({ text: { key: 'model.timeout', args: ['15'] } });
  });
});

describe('countModelCall without a run (INT-01 Q6; architecture 5.4)', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  function runless(): Promise<Record<string, unknown>[]> {
    return readRows('closeworkspace.ModelUsageStats', { consumer: 'CONVERSATION' }).then((rows) =>
      rows.filter((row) => row.run_ID === null || row.run_ID === undefined),
    );
  }

  it('counts a call made with no run in a row without run for consumer CONVERSATION (INT-01 Q6, R13)', async () => {
    await countModelCall(undefined, 'CONVERSATION', { input: 300, output: 6 });
    expect((await runless()).map((row) => [Number(row.calls), Number(row.inputTokens), Number(row.outputTokens)])).toEqual([[1, 300, 6]]);
  });

  it('adds a second call without run to the same row (INT-01 Q6, R13)', async () => {
    await countModelCall(undefined, 'CONVERSATION', { input: 300, output: 6 });
    expect((await runless()).map((row) => [Number(row.calls), Number(row.inputTokens), Number(row.outputTokens)])).toEqual([[2, 600, 12]]);
  });
});
