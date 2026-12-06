import cds from '@sap/cds';
import type { MockModel, MockModelAnswer } from '../../mock-model/server';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import { runAgentStep } from '../../srv/orchestrator/step-runner';
import {
  ACCRUALS_USER,
  CLOSE_USER,
  STORYLINE_DOCUMENTS,
  advanceTime,
  createPlannedRun,
  documentsOfRun,
  eventsBy,
  failedActivities,
  hasTextOf,
  journalOfRun,
  runRow,
  startTestRun,
  stepStatus,
  stepStatuses,
  toolCallEvents,
  usageOf,
  useFakeClock,
} from '../helpers/agent-run';
import { NOW, proposalsOf, setSetting } from '../helpers/close-run';
import { MOCK_CONFIG, asAnswer, configureMock, lookupsOf, spyOnReplay, startMock } from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';

const test = cds.test(ROOT);

/**
 * F-11 end-to-end tests of the armed failures of the mock model service (scope, scripted failures): each failure,
 * named as a scenario at the mock's start, fails its step through the live adapter as R7 requires: step FAILED,
 * plain-language entry, no trace event for the failed call, not counted, no retry, no fallback to replay.
 */

/** A live run through the default adapters against a mock started with a scenario. */
interface ScenarioRun {
  mock: MockModel;
  runId: string;
  replayCalls: number;
}

async function runScenario(scenario: string | undefined): Promise<ScenarioRun> {
  await test.data.reset();
  await setSetting('SCRIPTED', 'false');
  const mock = await startMock({ port: 0, scenario });
  const restoreHub = configureMock(mock.url);
  const replay = spyOnReplay();
  try {
    const { runId } = await startTestRun();
    return { mock, runId, replayCalls: replay.calls() };
  } finally {
    jest.restoreAllMocks();
    restoreHub();
    await mock.close();
    await setSetting('SCRIPTED', 'true');
  }
}

function usageRow(rows: Row[], consumer: string): { calls: number; inputTokens: number; outputTokens: number } {
  const row = rows.find((entry) => entry.consumer === consumer);
  return { calls: Number(row?.calls ?? 0), inputTokens: Number(row?.inputTokens ?? 0), outputTokens: Number(row?.outputTokens ?? 0) };
}

function keysOf(answers: readonly MockModelAnswer[], consumer: string): string[] {
  return answers.filter((answer) => answer.key.startsWith(`${consumer}/`)).map((answer) => answer.key);
}

function answerOf(answers: readonly MockModelAnswer[], key: string): MockModelAnswer | undefined {
  return answers.find((answer) => answer.key === key);
}

afterEach(() => {
  jest.useRealTimers();
});

describe('live run on the mock with a server error armed at ACCRUALS/2/2 (scenario server-error-accruals-2-2; R7)', () => {
  let run: ScenarioRun;

  beforeAll(async () => {
    run = await runScenario('server-error-accruals-2-2');
  });

  it('receives exactly one request for ACCRUALS/2/2, answered 500: no retry (F-11 AC-13, R7)', () => {
    expect(run.mock.answers.filter((answer) => answer.key === 'ACCRUALS/2/2').map((answer) => answer.status)).toEqual([500]);
  });

  it('receives no accruals request after ACCRUALS/2/2 (F-11 AC-13, R7)', () => {
    expect(keysOf(run.mock.answers, 'ACCRUALS')).toEqual(['ACCRUALS/2/1', 'ACCRUALS/2/2']);
  });

  it('ends step 2 FAILED with an entry that the model call failed (500) (F-11 AC-13, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect([
      await stepStatus(run.runId, 2),
      hasTextOf(failed, 'model.callFailed'),
      failed.some((row) => String(row.text).includes('500')),
    ]).toEqual(['FAILED', true, true]);
  });

  it('writes no trace event for the failed call: only the TOOL_CALL of call 1 by AGENT_ACCR_01 (F-11 AC-13, R7)', async () => {
    const events = await eventsBy(run.runId, ACCRUALS_USER);
    expect([events.length, toolCallEvents(events, 'SUCCEEDED', 'listUninvoicedReceipts').length]).toEqual([1, 1]);
  });

  it('counts for ACCRUALS call 1 only: 1 call, 820 input and 22 output tokens (F-11 AC-13, R7, R13)', async () => {
    expect(usageRow(await usageOf(run.runId), 'ACCRUALS')).toEqual({ calls: 1, inputTokens: 820, outputTokens: 22 });
  });

  it('posts nothing and proposes nothing (F-11 AC-13, R7)', async () => {
    expect([await journalOfRun(run.runId), await proposalsOf(run.runId)]).toEqual([[], []]);
  });

  it('does not fall back to the replay adapter (F-11 AC-13, R7)', () => {
    expect(run.replayCalls).toBe(0);
  });

  it('still ends step 1 DONE (F-11 AC-13)', async () => {
    expect(await stepStatus(run.runId, 1)).toBe('DONE');
  });

  it('ends the run FAILED (F-11 AC-13, R7)', async () => {
    expect((await runRow(run.runId)).status).toBe('FAILED');
  });
});

describe('live run on the mock with server-error-accruals-2-2, twice on a freshly loaded seed, and once without a scenario (F-11 AC-20)', () => {
  let first: ScenarioRun;
  let second: ScenarioRun;
  let plain: ScenarioRun;

  beforeAll(async () => {
    first = await runScenario('server-error-accruals-2-2');
    second = await runScenario('server-error-accruals-2-2');
    plain = await runScenario(undefined);
  });

  it('fails both runs at the same key with the same answer (F-11 AC-20, R7)', () => {
    const failing = (run: ScenarioRun): [string, number, unknown][] =>
      run.mock.answers.filter((answer) => answer.status !== 200).map((answer) => [answer.key, answer.status, answer.body]);
    expect(failing(first)).toEqual([['ACCRUALS/2/2', 500, answerOf(first.mock.answers, 'ACCRUALS/2/2')?.body]]);
    expect(failing(second)).toEqual(failing(first));
  });

  it('answers every other key of both runs with the same body as the run without a scenario (F-11 AC-20)', () => {
    for (const run of [first, second]) {
      for (const answer of run.mock.answers.filter((entry) => entry.key !== 'ACCRUALS/2/2')) {
        expect([answer.key, answer.body]).toEqual([answer.key, answerOf(plain.mock.answers, answer.key)?.body]);
      }
    }
  });
});

describe('live run on the mock with a rate limit armed at CLOSING_ADVISOR/1/1 (scenario rate-limit-advisor-1-1; R7)', () => {
  let run: ScenarioRun;

  beforeAll(async () => {
    run = await runScenario('rate-limit-advisor-1-1');
  });

  it('receives exactly one request for CLOSING_ADVISOR/1/1, answered 429 (F-11 AC-14, R7)', () => {
    expect(run.mock.answers.filter((answer) => answer.key === 'CLOSING_ADVISOR/1/1').map((answer) => answer.status)).toEqual([429]);
  });

  it('ends step 1 FAILED with an entry that there were too many requests (F-11 AC-14, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'CLOSING_ADVISOR');
    expect([await stepStatus(run.runId, 1), hasTextOf(failed, 'model.tooManyRequests')]).toEqual(['FAILED', true]);
  });

  it('writes no trace event for the failed call and counts nothing for CLOSING_ADVISOR (F-11 AC-14, R7, R13)', async () => {
    expect([await eventsBy(run.runId, CLOSE_USER), usageRow(await usageOf(run.runId), 'CLOSING_ADVISOR').calls]).toEqual([[], 0]);
  });

  it('does not fall back to the replay adapter and leaves the run WAITING_FOR_DECISION on the step 2 proposal (F-11 AC-14, R7)', async () => {
    expect([run.replayCalls, (await runRow(run.runId)).status]).toEqual([0, 'WAITING_FOR_DECISION']);
  });
});

describe('step 1 on the mock with a reply after 16 seconds armed at CLOSING_ADVISOR/1/1 (scenario slow-reply-advisor-1-1; R7)', () => {
  let mock: MockModel;
  let runId: string;
  let statusAt14s: string;

  beforeAll(async () => {
    await test.data.reset();
    mock = await startMock({ port: 0, scenario: 'slow-reply-advisor-1-1' });
    runId = await createPlannedRun();
    const live = new OrchestrationModelAdapter({ ...MOCK_CONFIG }, { url: mock.url });
    useFakeClock();
    try {
      const done = runAgentStep({ runId, seqNo: 1, model: live, now: () => NOW });
      await advanceTime(14_000);
      statusAt14s = await stepStatus(runId, 1);
      await advanceTime(2_000);
      await advanceTime(1_000);
      await done;
    } finally {
      jest.useRealTimers();
    }
  });

  afterAll(async () => {
    await mock.close();
  });

  it('keeps step 1 IN_PROGRESS before 15 seconds have passed (F-11 AC-15, R7)', () => {
    expect(statusAt14s).toBe('IN_PROGRESS');
  });

  it('cancels the call at 15 seconds and ends step 1 FAILED with an entry that the model did not answer in time (F-11 AC-15, R7)', async () => {
    expect([await stepStatus(runId, 1), hasTextOf(await failedActivities(runId), 'model.timeout')]).toEqual(['FAILED', true]);
  });

  it('writes no trace event for the timed-out call and does not count it (F-11 AC-15, R7, R13)', async () => {
    expect([await eventsBy(runId, CLOSE_USER), usageRow(await usageOf(runId), 'CLOSING_ADVISOR').calls]).toEqual([[], 0]);
  });

  it('sends CLOSING_ADVISOR/1/1 once and no further call of step 1 (F-11 AC-15, R7)', () => {
    expect(keysOf(mock.answers, 'CLOSING_ADVISOR').filter((key) => key !== 'CLOSING_ADVISOR/1/1')).toEqual([]);
  });
});

describe('live run on the mock with the input filter armed at ACCRUALS/2/1 (scenario input-filter-accruals-2-1; R7)', () => {
  let run: ScenarioRun;

  beforeAll(async () => {
    run = await runScenario('input-filter-accruals-2-1');
  });

  it('answers ACCRUALS/2/1 as a blocked prompt with 400 (F-11 AC-16, R7)', () => {
    expect(answerOf(run.mock.answers, 'ACCRUALS/2/1')?.status).toBe(400);
  });

  it('ends step 2 FAILED with an entry that the request was blocked (F-11 AC-16, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect([await stepStatus(run.runId, 2), hasTextOf(failed, 'model.requestBlocked')]).toEqual(['FAILED', true]);
  });

  it('sends no further model call for step 2 (F-11 AC-16, R7)', () => {
    expect(keysOf(run.mock.answers, 'ACCRUALS')).toEqual(['ACCRUALS/2/1']);
  });

  it('counts nothing for ACCRUALS, posts nothing and does not fall back to replay (F-11 AC-16, R7, R13)', async () => {
    expect([usageRow(await usageOf(run.runId), 'ACCRUALS').calls, await journalOfRun(run.runId), run.replayCalls]).toEqual([0, [], 0]);
  });
});

describe('live run on the mock with the output filter armed at ACCRUALS/2/1 (scenario output-filter-accruals-2-1; R7)', () => {
  let run: ScenarioRun;

  beforeAll(async () => {
    run = await runScenario('output-filter-accruals-2-1');
  });

  it('answers ACCRUALS/2/1 with 200 and finish reason content_filter (F-11 AC-17, R7)', () => {
    const answer = answerOf(run.mock.answers, 'ACCRUALS/2/1');
    expect([answer?.status, asAnswer(answer?.body).final_result?.choices?.[0]?.finish_reason]).toEqual([200, 'content_filter']);
  });

  it('ends step 2 FAILED with an entry that the model reply was blocked (F-11 AC-17, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect([await stepStatus(run.runId, 2), hasTextOf(failed, 'model.replyFiltered')]).toEqual(['FAILED', true]);
  });

  it('does not count the filtered call and posts nothing (F-11 AC-17, R7, R13)', async () => {
    expect([usageRow(await usageOf(run.runId), 'ACCRUALS').calls, await journalOfRun(run.runId)]).toEqual([0, []]);
  });

  it('writes no trace event for the filtered call (F-11 AC-17, R7)', async () => {
    expect(await eventsBy(run.runId, ACCRUALS_USER)).toEqual([]);
  });
});

describe('live run on the mock with a malformed reply armed at ACCRUALS/2/3 (scenario malformed-reply-accruals-2-3; R7)', () => {
  let run: ScenarioRun;
  let events: Row[];

  beforeAll(async () => {
    run = await runScenario('malformed-reply-accruals-2-3');
    events = await eventsBy(run.runId, ACCRUALS_USER);
  });

  it('ends step 2 FAILED with an entry that the model answer cannot be used (F-11 AC-18, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect([await stepStatus(run.runId, 2), hasTextOf(failed, 'model.answerInvalid')]).toEqual(['FAILED', true]);
  });

  it('writes no TOOL_CALL event for the malformed reply: no requestPosting (F-11 AC-18, R7)', () => {
    expect(toolCallEvents(events, undefined, 'requestPosting')).toEqual([]);
  });

  it('posts nothing and counts calls 1 and 2 only (F-11 AC-18, R7, R13)', async () => {
    expect([await journalOfRun(run.runId), usageRow(await usageOf(run.runId), 'ACCRUALS').calls]).toEqual([[], 2]);
  });
});

describe('live run on the mock with the amount 48,000.00 EUR injected at ACCRUALS/2/3 (scenario figure-in-tool-call-accruals-2-3; R4)', () => {
  let run: ScenarioRun;
  let events: Row[];

  beforeAll(async () => {
    run = await runScenario('figure-in-tool-call-accruals-2-3');
    events = await eventsBy(run.runId, ACCRUALS_USER);
  });

  it('rejects the tool call by validation: one TOOL_CALL event FAILED, for requestPosting (F-11 AC-19, R4, R7)', () => {
    expect([toolCallEvents(events, 'FAILED').length, toolCallEvents(events, 'FAILED', 'requestPosting').length]).toEqual([1, 1]);
  });

  it('ends step 2 FAILED (F-11 AC-19, R4, R7)', async () => {
    expect(await stepStatus(run.runId, 2)).toBe('FAILED');
  });

  it('creates no journal line and no proposal (F-11 AC-19, R4, R7)', async () => {
    expect([await journalOfRun(run.runId), await proposalsOf(run.runId)]).toEqual([[], []]);
  });
});

describe('scripted run while the mock runs with server-error-accruals-2-2 (AD-07, G7)', () => {
  let mock: MockModel;
  let runId: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'true');
    mock = await startMock({ port: 0, scenario: 'server-error-accruals-2-2' });
    restoreHub = configureMock(mock.url);
    ({ runId } = await startTestRun());
  });

  afterAll(async () => {
    restoreHub();
    await mock.close();
  });

  it('reaches the storyline outcome from the stored responses (F-11 AC-22, R1)', async () => {
    const proposals = await proposalsOf(runId);
    expect([await stepStatuses(runId), await documentsOfRun(runId), proposals.map((row) => cents(row.amount))]).toEqual([
      ['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'],
      STORYLINE_DOCUMENTS,
      [4820000],
    ]);
  });

  it('sends the mock no completion request (F-11 AC-22, AD-07)', () => {
    expect(mock.answers).toEqual([]);
  });

  it('sends the mock no lookup either (F-11 AC-22, AD-07)', () => {
    expect(lookupsOf(mock)).toEqual([]);
  });
});
