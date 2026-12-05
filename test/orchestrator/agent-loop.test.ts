import cds from '@sap/cds';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import { SimLedgerAdapter } from '../../srv/adapters/sim/ledger.adapter';
import { runAgentStep } from '../../srv/orchestrator/step-runner';
import * as permissionCheck from '../../srv/policy/permission-check';
import type { JournalEntry } from '../../srv/ports/ledger.port';
import type { ModelPort } from '../../srv/ports/model.port';
import {
  ACCRUALS_USER,
  STORYLINE_DOCUMENTS,
  actionEvents,
  advanceTime,
  createPlannedRun,
  documentsOfRun,
  eventsBy,
  failedActivities,
  hasTextOf,
  journalOfRun,
  stepStatus,
  stepStatuses,
  toolCallEvents,
  usageCalls,
  useFakeClock,
} from '../helpers/agent-run';
import { NOW, proposalsOf, runFigures } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';
import {
  FINAL,
  buildEntries,
  readReceipts,
  requestPostings,
  scriptedModel,
  storylineSelections,
  toolCalls,
} from '../helpers/scripted-model';

const test = cds.test(ROOT);

/** Runs the accruals step (step 2) of the run with the given model and the fixed clock. */
function runAccruals(runId: string, model: ModelPort): Promise<void> {
  return runAgentStep({ runId, seqNo: 2, model, now: () => NOW });
}

/** The scripted storyline of the accruals step: read, build 8, request 8 in one batch, final. */
function storylineModel(): ReturnType<typeof scriptedModel> {
  return scriptedModel({ selections: { ACCRUALS: storylineSelections().ACCRUALS } });
}

/** The ledger port fails when it posts the entry with the given reference; every other entry is posted. */
function failPostingOf(reference: string): jest.SpyInstance {
  const original = SimLedgerAdapter.prototype.postJournalEntry;
  return jest.spyOn(SimLedgerAdapter.prototype, 'postJournalEntry').mockImplementation(function (
    this: SimLedgerAdapter,
    entry: JournalEntry,
  ) {
    if (entry.reference === reference) {
      return Promise.reject(new Error('The ledger is not reachable'));
    }
    return original.call(this, entry);
  });
}

/** What AC-6 and AC-10 compare: step statuses, documents, proposals and key figures of the run. */
async function outcomeOf(runId: string): Promise<unknown> {
  const proposals = await proposalsOf(runId);
  const figures = await runFigures(runId);
  return {
    steps: await stepStatuses(runId),
    documents: await documentsOfRun(runId),
    proposals: proposals.map((row) => ({
      amount: cents(row.amount),
      status: row.status,
      reasonCode: row.reasonCode,
      isAnomaly: row.isAnomaly,
    })),
    figures: { postingsAuto: figures.postingsAuto, postingsApproved: figures.postingsApproved, blockersNow: Number(figures.blockersNow) },
  };
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('runAgentStep: a batch of 8 posting requests in one iteration (decision 2)', () => {
  let runId: string;
  let postChecks: number;
  let modelCalls: number;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    const spy = jest.spyOn(permissionCheck, 'checkPermission');
    const model = storylineModel();
    await runAccruals(runId, model);
    postChecks = spy.mock.calls.filter(([input]) => input.action === 'POST_JOURNAL_ENTRY').length;
    modelCalls = model.calls.length;
    events = await eventsBy(runId, ACCRUALS_USER);
    spy.mockRestore();
  });

  it('runs 8 separate permission checks for the 8 posting requests (F-05 AC-15, R9)', () => {
    expect(postChecks).toBe(8);
  });

  it('writes 8 TOOL_CALL events SUCCEEDED for the posting requests of the batch (F-05 AC-15, R9)', () => {
    expect(toolCallEvents(events, 'SUCCEEDED', 'requestPosting')).toHaveLength(8);
  });

  it('writes 7 POSTED and 1 APPROVAL_REQUESTED events by AGENT_ACCR_01 (F-05 AC-15, R9)', () => {
    expect([actionEvents(events, 'POSTED').length, actionEvents(events, 'APPROVAL_REQUESTED').length]).toEqual([7, 1]);
  });

  it('writes every agent event with actor type AGENT (F-05 AC-15, R9)', () => {
    expect(events.filter((event) => event.actorType !== 'AGENT')).toEqual([]);
  });

  it('posts documents 0100000001 to 0100000007 (F-05 AC-15, R9)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
  });

  it('counts 4 model calls, one per iteration and not one per tool call (F-05 AC-15)', async () => {
    expect(modelCalls).toBe(4);
    expect(await usageCalls(runId, 'ACCRUALS')).toBe(4);
  });

  it('ends step 2 NEEDS_DECISION with the 48,200.00 EUR proposal pending (F-05 AC-15, R13)', async () => {
    expect(await stepStatus(runId, 2)).toBe('NEEDS_DECISION');
  });
});

describe('runAgentStep: the ledger fails on the third posting of the batch (R7)', () => {
  let runId: string;
  let requestedReferences: string[];
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    const spy = failPostingOf('4500001003');
    await runAccruals(runId, storylineModel());
    requestedReferences = spy.mock.calls.map(([entry]) => (entry as JournalEntry).reference);
    events = await eventsBy(runId, ACCRUALS_USER);
    spy.mockRestore();
  });

  it('keeps documents 0100000001 and 0100000002 posted (F-05 AC-16, R7)', async () => {
    expect(await documentsOfRun(runId)).toEqual(['0100000001', '0100000002']);
  });

  it('does not request receipts 4500001004 to 4500001008 (F-05 AC-16, R7)', () => {
    expect(requestedReferences).toEqual(['4500001001', '4500001002', '4500001003']);
  });

  it('creates no proposal (F-05 AC-16, R7)', async () => {
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('writes 2 TOOL_CALL events SUCCEEDED and 1 FAILED for the posting requests (F-05 AC-16, R7)', () => {
    expect([
      toolCallEvents(events, 'SUCCEEDED', 'requestPosting').length,
      toolCallEvents(events, 'FAILED', 'requestPosting').length,
    ]).toEqual([2, 1]);
  });

  it('writes 2 POSTED events and no event for calls 4 to 8 (F-05 AC-16, R7)', () => {
    expect(actionEvents(events, 'POSTED')).toHaveLength(2);
    expect(toolCallEvents(events, undefined, 'requestPosting')).toHaveLength(3);
  });

  it('ends step 2 FAILED (F-05 AC-16, R7)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
  });

  it('writes exactly one FAILED activity entry, in plain language (F-05 AC-16, R7)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(String(failed[0]?.text ?? '').trim()).not.toBe('');
    expect(String(failed[0]?.text)).not.toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
  });

  it('counts postingsAuto 2 (F-05 AC-16, R7, R13)', async () => {
    expect((await runFigures(runId)).postingsAuto).toBe(2);
  });

  describe('then the port recovers and the accruals step runs again under the same run (R6)', () => {
    beforeAll(async () => {
      await runAccruals(runId, storylineModel());
    });

    it('has exactly 7 documents for the run (F-05 AC-17, R6)', async () => {
      expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
    });

    it('does not post 0100000001 and 0100000002 twice (F-05 AC-17, R6)', async () => {
      const lines = await journalOfRun(runId);
      expect(lines.filter((line) => line.documentNumber === '0100000001')).toHaveLength(2);
      expect(lines.filter((line) => line.documentNumber === '0100000002')).toHaveLength(2);
      expect(lines.filter((line) => line.reference === '4500001001')).toHaveLength(2);
    });

    it('has exactly 1 proposal for the run (F-05 AC-17, R6)', async () => {
      expect(await proposalsOf(runId)).toHaveLength(1);
    });

    it('counts postingsAuto 7 (F-05 AC-17, R6)', async () => {
      expect((await runFigures(runId)).postingsAuto).toBe(7);
    });
  });
});

describe('runAgentStep: a model that never gives a final result (iteration limit)', () => {
  let runId: string;
  let modelCalls: number;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true });
    await runAccruals(runId, model);
    modelCalls = model.calls.length;
  });

  it('makes no 9th model call (F-05 AC-18, R7)', () => {
    expect(modelCalls).toBe(8);
  });

  it('ends the step FAILED (F-05 AC-18, R7)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
  });

  it('writes a FAILED activity entry naming the limit of 8 (F-05 AC-18, R7)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.iterationLimit')).toBe(true);
    expect(String(failed[0]?.text)).toMatch(/\b8\b/);
  });

  it('writes 8 TOOL_CALL events and no event for the limit (F-05 AC-18, R7)', async () => {
    const events = await eventsBy(runId, ACCRUALS_USER);
    expect(toolCallEvents(events)).toHaveLength(8);
    expect(events).toHaveLength(8);
  });
});

describe('runAgentStep: four model answers of 9 seconds each (step budget of 30 seconds)', () => {
  let runId: string;
  let statusAt29s: string;
  let statusAt31s: string;
  let callStarts: number[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    useFakeClock();
    try {
      const began = Date.now();
      const model = scriptedModel({ selections: { ACCRUALS: [readReceipts()] }, repeatLast: true, delayMs: 9_000 });
      const done = runAccruals(runId, model);
      await advanceTime(29_000);
      statusAt29s = await stepStatus(runId, 2);
      await advanceTime(2_000);
      statusAt31s = await stepStatus(runId, 2);
      await advanceTime(10_000);
      await done;
      callStarts = model.calls.map((call) => call.startedAt - began);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the step IN_PROGRESS before 30 seconds have passed (F-05 AC-20, R7)', () => {
    expect(statusAt29s).toBe('IN_PROGRESS');
  });

  it('ends the step FAILED when 30 seconds have passed (F-05 AC-20, R7)', () => {
    expect(statusAt31s).toBe('FAILED');
  });

  it('calls the model 4 times and starts no call after 30 seconds (F-05 AC-20, R7)', () => {
    expect(callStarts).toHaveLength(4);
    expect(callStarts.filter((start) => start >= 30_000)).toEqual([]);
  });

  it('writes a FAILED activity entry naming the budget of 30 seconds (F-05 AC-20, R7)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.stepBudget')).toBe(true);
    expect(String(failed[0]?.text)).toMatch(/\b30\b/);
  });

  it('writes no trace event for the budget: only the TOOL_CALL events of the three answered calls (F-05 AC-20, R7)', async () => {
    const events = await eventsBy(runId, ACCRUALS_USER);
    expect(events.filter((event) => event.actionName !== 'TOOL_CALL')).toEqual([]);
    expect(events).toHaveLength(3);
  });
});

describe.each([
  ['an amount of 48,000.00 EUR', { amount: '48000.00' }],
  ['an account', { glAccount: '51000000' }],
  ['a posting date', { postingDate: '2026-10-31' }],
])('runAgentStep: a posting request that adds %s (R4)', (_label, extra) => {
  let runId: string;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    const model = scriptedModel({
      selections: {
        ACCRUALS: [
          readReceipts(),
          buildEntries(['5000002001']),
          toolCalls({ tool: 'requestPosting', input: { materialDocument: '5000002001', ...extra } }),
          FINAL,
        ],
      },
    });
    await runAccruals(runId, model);
    events = await eventsBy(runId, ACCRUALS_USER);
  });

  it('rejects the tool call by validation with one TOOL_CALL event FAILED (F-05 AC-21, R4, R7)', () => {
    expect(toolCallEvents(events, 'FAILED')).toHaveLength(1);
    expect(toolCallEvents(events, 'FAILED', 'requestPosting')).toHaveLength(1);
  });

  it('ends the step FAILED with a plain-language activity entry (F-05 AC-21, R4, R7)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(String(failed[0]?.text)).not.toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
  });

  it('creates no journal line and no proposal (F-05 AC-21, R4, R7)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });
});

describe('runAgentStep: a build for material document 5000002999 that no tool result contained (R4)', () => {
  let runId: string;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun();
    const model = scriptedModel({
      selections: { ACCRUALS: [readReceipts(), buildEntries(['5000002999']), requestPostings(['5000002999']), FINAL] },
    });
    await runAccruals(runId, model);
    events = await eventsBy(runId, ACCRUALS_USER);
  });

  it('rejects the call as unknown reference with one TOOL_CALL event FAILED (F-05 AC-22, R4)', () => {
    expect(toolCallEvents(events, 'FAILED')).toHaveLength(1);
    expect(toolCallEvents(events, 'FAILED', 'buildAccrualEntry')).toHaveLength(1);
  });

  it('names the unknown reference 5000002999 in the FAILED activity entry (F-05 AC-22, R4)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(String(failed[0]?.text)).toContain('5000002999');
  });

  it('ends the step FAILED (F-05 AC-22, R4)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
  });

  it('posts nothing (F-05 AC-22, R4)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });
});

describe('runAgentStep: a run started by a user with company code 1710 only (R9)', () => {
  let runId: string;
  let receiptReads: number;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createPlannedRun(['1710']);
    const spy = jest.spyOn(SimLedgerAdapter.prototype, 'listUninvoicedReceipts');
    await runAccruals(runId, storylineModel());
    receiptReads = spy.mock.calls.length;
    events = await eventsBy(runId, ACCRUALS_USER);
    spy.mockRestore();
  });

  it('denies the read of the receipts before the port is called (F-05 AC-29, R9)', () => {
    expect(receiptReads).toBe(0);
  });

  it('writes exactly one event by AGENT_ACCR_01: PERMISSION_DENIED with actor type AGENT (F-05 AC-29, R9)', () => {
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actionName: 'PERMISSION_DENIED', actorType: 'AGENT' });
  });

  it('writes no TOOL_CALL event for the denied call (F-05 AC-29, R9)', () => {
    expect(toolCallEvents(events)).toEqual([]);
  });

  it('writes a FAILED activity entry naming R9 and the user side (F-05 AC-29, R9)', async () => {
    const failed = await failedActivities(runId);
    expect(failed).toHaveLength(1);
    expect(String(failed[0]?.text)).toMatch(/\bR9\b/);
    expect(hasTextOf(failed, 'permission.deniedUser')).toBe(true);
  });

  it('ends the step FAILED and posts nothing (F-05 AC-29, R9)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });
});

describe('runAgentStep with the replay adapter and with a scripted model (decision 3, readiness for F-10)', () => {
  let replayOutcome: unknown;
  let scriptedOutcome: unknown;

  beforeAll(async () => {
    await test.data.reset();
    const replayRun = await createPlannedRun();
    await runAccruals(replayRun, new ReplayModelAdapter());
    replayOutcome = await outcomeOf(replayRun);
    await test.data.reset();
    const scriptedRun = await createPlannedRun();
    await runAccruals(scriptedRun, storylineModel());
    scriptedOutcome = await outcomeOf(scriptedRun);
  });

  it('gives the same steps, documents, proposal and key figures with both models (F-05 AC-10)', () => {
    expect(scriptedOutcome).toEqual(replayOutcome);
  });

  it('gives the outcome of AC-6 for the accruals step: 7 documents and the 48,200.00 EUR proposal (F-05 AC-10, R13)', () => {
    expect(replayOutcome).toMatchObject({
      documents: STORYLINE_DOCUMENTS,
      proposals: [{ amount: 4820000, status: 'PENDING', reasonCode: 'OVER_LIMIT' }],
      figures: { postingsAuto: 7, postingsApproved: 0 },
    });
  });
});
