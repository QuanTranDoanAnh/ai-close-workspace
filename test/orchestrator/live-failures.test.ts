import cds from '@sap/cds';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import { runAgentStep } from '../../srv/orchestrator/step-runner';
import {
  ACCRUALS_USER,
  CLOSE_USER,
  advanceTime,
  createPlannedRun,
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
import type { HubConsumer, HubReply, HubStandIn } from '../helpers/hub-stand-in';
import {
  HUB_CONFIG,
  configureHub,
  hangReply,
  httpErrorReply,
  malformedReply,
  outputFilteredReply,
  repliesFromStored,
  startHubStandIn,
  toolCallsReply,
} from '../helpers/hub-stand-in';
import { ROOT } from '../helpers/model';
import type { RecordingModel } from '../helpers/scripted-model';
import { MATERIAL_DOCUMENTS, throwingModel } from '../helpers/scripted-model';
import type { Row } from '../helpers/seed';

const test = cds.test(ROOT);

/** The stored storyline replies with reply `callNo` of a consumer replaced (F-10 AC-8 to AC-12). */
function storylineWith(consumer: HubConsumer, callNo: number, reply: HubReply): Partial<Record<HubConsumer, HubReply[]>> {
  const replies = repliesFromStored();
  const list = [...(replies[consumer] ?? [])];
  list[callNo - 1] = reply;
  return { ...replies, [consumer]: list };
}

/** A live run (SCRIPTED = false) on a stand-in hub with the given replies; the replay adapter must not be reached. */
interface LiveRun {
  hub: HubStandIn;
  replay: RecordingModel;
  runId: string;
  restore: () => Promise<void>;
}

async function startLiveRun(replies: Partial<Record<HubConsumer, HubReply[]>>): Promise<LiveRun> {
  await test.data.reset();
  await setSetting('SCRIPTED', 'false');
  const restoreHub = configureHub();
  const hub = await startHubStandIn({ replies });
  const replay = throwingModel();
  const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
  const { runId } = await startTestRun({ start: { modelAdapters: { replay, live: () => live } } });
  return {
    hub,
    replay,
    runId,
    restore: async () => {
      await hub.close();
      restoreHub();
      await setSetting('SCRIPTED', 'true');
    },
  };
}

function usageRow(rows: Row[], consumer: string): { calls: number; inputTokens: number; outputTokens: number } {
  const row = rows.find((entry) => entry.consumer === consumer);
  return { calls: Number(row?.calls ?? 0), inputTokens: Number(row?.inputTokens ?? 0), outputTokens: Number(row?.outputTokens ?? 0) };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('live run: the hub answers accruals call 2 with HTTP 500 (R7; Q5)', () => {
  let run: LiveRun;
  let events: Row[];

  beforeAll(async () => {
    run = await startLiveRun(storylineWith('ACCRUALS', 2, httpErrorReply(500)));
    events = await eventsBy(run.runId, ACCRUALS_USER);
  });

  afterAll(async () => {
    await run.restore();
  });

  it('ends step 2 FAILED (F-10 AC-8, R7)', async () => {
    expect((await stepStatuses(run.runId))[1]).toBe('FAILED');
  });

  it('writes one FAILED activity entry that the model call failed (F-10 AC-8, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.callFailed')).toBe(true);
  });

  it('posts nothing and proposes nothing (F-10 AC-8, R7)', async () => {
    expect(await journalOfRun(run.runId)).toEqual([]);
    expect(await proposalsOf(run.runId)).toEqual([]);
  });

  it('writes no trace event for the failed call: only the TOOL_CALL of call 1 by AGENT_ACCR_01 (F-10 AC-8, R7)', () => {
    expect(events).toHaveLength(1);
    expect(toolCallEvents(events, 'SUCCEEDED', 'listUninvoicedReceipts')).toHaveLength(1);
  });

  it('sends exactly one request for accruals call 2: no retry (F-10 AC-8, R7)', () => {
    expect(run.hub.requestsOf('ACCRUALS')).toHaveLength(2);
  });

  it('does not fall back to the replay adapter (F-10 AC-8, R7)', () => {
    expect(run.replay.calls).toHaveLength(0);
  });

  it('counts only call 1 of the accruals step: 1 call, 1,200 input and 85 output tokens (F-10 AC-8, R7)', async () => {
    expect(usageRow(await usageOf(run.runId), 'ACCRUALS')).toEqual({ calls: 1, inputTokens: 1200, outputTokens: 85 });
  });

  it('still ends step 1 DONE (F-10 AC-8, R7)', async () => {
    expect((await stepStatuses(run.runId))[0]).toBe('DONE');
  });

  it('fails the run (F-10 AC-8, R7)', async () => {
    expect((await runRow(run.runId)).status).toBe('FAILED');
  });
});

describe('live run: the hub does not answer closing advisor call 1 within 15 seconds (R7; architecture 7.6)', () => {
  let hub: HubStandIn;
  let runId: string;
  let statusAt14s: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    restoreHub = configureHub();
    hub = await startHubStandIn({ replies: { CLOSING_ADVISOR: [hangReply()] } });
    runId = await createPlannedRun();
    const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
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
    await hub.close();
    restoreHub();
  });

  it('keeps step 1 IN_PROGRESS before 15 seconds have passed (F-10 AC-9, R7)', () => {
    expect(statusAt14s).toBe('IN_PROGRESS');
  });

  it('cancels the call at 15 seconds and ends step 1 FAILED (F-10 AC-9, R7)', async () => {
    expect(await stepStatus(runId, 1)).toBe('FAILED');
  });

  it('writes a FAILED activity entry that the model did not answer in time (F-10 AC-9, R7)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.timeout')).toBe(true);
  });

  it('writes no trace event for the timed-out call (F-10 AC-9, R7)', async () => {
    expect(await eventsBy(runId, CLOSE_USER)).toEqual([]);
  });

  it('does not count the timed-out call (F-10 AC-9, R7)', async () => {
    expect(usageRow(await usageOf(runId), 'CLOSING_ADVISOR').calls).toBe(0);
  });

  it('sent the call to the hub once (F-10 AC-9, R7)', () => {
    expect(hub.requestsOf('CLOSING_ADVISOR')).toHaveLength(1);
  });
});

describe('live run: the output filter blocks the reply to accruals call 1 (R7)', () => {
  let run: LiveRun;

  beforeAll(async () => {
    run = await startLiveRun(storylineWith('ACCRUALS', 1, outputFilteredReply()));
  });

  afterAll(async () => {
    await run.restore();
  });

  it('ends step 2 FAILED (F-10 AC-10, R7)', async () => {
    expect((await stepStatuses(run.runId))[1]).toBe('FAILED');
  });

  it('writes a FAILED activity entry that the content filter blocked the model reply (F-10 AC-10, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.replyFiltered')).toBe(true);
  });

  it('makes no further model call for step 2 (F-10 AC-10, R7)', () => {
    expect(run.hub.requestsOf('ACCRUALS')).toHaveLength(1);
  });

  it('posts nothing (F-10 AC-10, R7)', async () => {
    expect(await journalOfRun(run.runId)).toEqual([]);
    expect(await proposalsOf(run.runId)).toEqual([]);
  });

  it('does not count the blocked call (F-10 AC-10, R7)', async () => {
    expect(usageRow(await usageOf(run.runId), 'ACCRUALS').calls).toBe(0);
  });
});

describe('live run: accruals call 1 is answered with malformed tool arguments (R7; F-05 decision 10)', () => {
  let run: LiveRun;

  beforeAll(async () => {
    run = await startLiveRun(storylineWith('ACCRUALS', 1, malformedReply('listUninvoicedReceipts', '{"materialDocument":')));
  });

  afterAll(async () => {
    await run.restore();
  });

  it('ends step 2 FAILED (F-10 AC-11, R7)', async () => {
    expect((await stepStatuses(run.runId))[1]).toBe('FAILED');
  });

  it('writes a FAILED activity entry that the model answer cannot be used (F-10 AC-11, R7)', async () => {
    const failed = (await failedActivities(run.runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.answerInvalid')).toBe(true);
  });

  it('writes no TOOL_CALL event for the malformed reply (F-10 AC-11, R7)', async () => {
    expect(toolCallEvents(await eventsBy(run.runId, ACCRUALS_USER))).toEqual([]);
  });

  it('posts nothing (F-10 AC-11, R7)', async () => {
    expect(await journalOfRun(run.runId)).toEqual([]);
  });

  it('does not count the failed call (F-10 AC-11, R7)', async () => {
    expect(usageRow(await usageOf(run.runId), 'ACCRUALS').calls).toBe(0);
  });
});

describe.each([
  ['an amount of 48,000.00 EUR', { amount: '48000.00' }],
  ['the account 51000000', { glAccount: '51000000' }],
  ['the posting date 2026-10-31', { postingDate: '2026-10-31' }],
])('live run: accruals call 3 requests a posting with %s added to the tool input (R4)', (_label, extra) => {
  let run: LiveRun;
  let events: Row[];

  beforeAll(async () => {
    const call3 = toolCallsReply(
      ...MATERIAL_DOCUMENTS.map((materialDocument, i) => ({
        tool: 'requestPosting',
        input: i === 0 ? { materialDocument, ...extra } : { materialDocument },
      })),
    );
    run = await startLiveRun(storylineWith('ACCRUALS', 3, call3));
    events = await eventsBy(run.runId, ACCRUALS_USER);
  });

  afterAll(async () => {
    await run.restore();
  });

  it('rejects the tool call by validation: one TOOL_CALL event FAILED (F-10 AC-12, R4, R7)', () => {
    expect(toolCallEvents(events, 'FAILED')).toHaveLength(1);
    expect(toolCallEvents(events, 'FAILED', 'requestPosting')).toHaveLength(1);
  });

  it('ends step 2 FAILED (F-10 AC-12, R4, R7)', async () => {
    expect((await stepStatuses(run.runId))[1]).toBe('FAILED');
  });

  it('creates no journal line and no proposal (F-10 AC-12, R4, R7)', async () => {
    expect(await journalOfRun(run.runId)).toEqual([]);
    expect(await proposalsOf(run.runId)).toEqual([]);
  });
});
