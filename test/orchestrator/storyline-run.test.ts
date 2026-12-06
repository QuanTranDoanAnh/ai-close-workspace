import fs from 'node:fs';
import path from 'node:path';
import cds from '@sap/cds';
import type { StoredResponse } from '../../srv/adapters/model/replay.adapter';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import { approveProposal } from '../../srv/orchestrator/proposal-lifecycle';
import {
  ACCRUALS_USER,
  CLOSE_USER,
  SEVEN_RECEIPTS,
  STORYLINE_DOCUMENTS,
  actionEvents,
  activitiesOf,
  captureLog,
  documentsOfRun,
  eventsBy,
  hasTextOf,
  hashOf,
  journalOfRun,
  pendingProposals,
  runRow,
  startTestRun,
  stepStatuses,
  textPattern,
  toolCallEvents,
  usageOf,
} from '../helpers/agent-run';
import { CONTROLLER, NOW, proposalsOf, runFigures, traceEvents } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';
import type { RecordingModel } from '../helpers/scripted-model';
import { recordingModel, serialisedRequest, throwingModel } from '../helpers/scripted-model';
import { seedRows } from '../fixtures/seed-files';

const test = cds.test(ROOT);

const STORED = path.join(ROOT, 'srv', 'adapters', 'model', 'storyline-responses.json');

/** The stored storyline responses, whether the file holds a list or an object with a `responses` list. */
function storedResponses(): StoredResponse[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(STORED, 'utf8'));
  const list = Array.isArray(parsed) ? parsed : (parsed as { responses?: unknown }).responses;
  return Array.isArray(list) ? (list as StoredResponse[]) : [];
}

/** The stored token counts of a response; the hand-written F-05 form has none and counts 0. */
function tokensOf(response: StoredResponse): { input: number; output: number } {
  const counts = response as unknown as { inputTokens?: unknown; outputTokens?: unknown };
  return { input: Number(counts.inputTokens ?? 0), output: Number(counts.outputTokens ?? 0) };
}

/** The usage a full replay of a consumer's stored responses gives: one call per response, the sums of their tokens. */
function storedUsage(consumer: string): { consumer: string; calls: number; inputTokens: number; outputTokens: number } {
  const responses = storedResponses().filter((response) => response.consumer === consumer);
  return {
    consumer,
    calls: responses.length,
    inputTokens: responses.reduce((sum, response) => sum + tokensOf(response).input, 0),
    outputTokens: responses.reduce((sum, response) => sum + tokensOf(response).output, 0),
  };
}

/** Integer cents as the en-formatted amount of the texts, for example 4820000 as '48,200.00'. */
function formatted(amountCents: number): string {
  const whole = Math.trunc(amountCents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole}.${String(amountCents % 100).padStart(2, '0')}`;
}

/** The pending proposal of a run; fails when there is none. */
async function pendingId(runId: string): Promise<string> {
  const id = (await pendingProposals(runId))[0]?.ID;
  if (typeof id !== 'string') {
    throw new Error(`No pending proposal in run ${runId}`);
  }
  return id;
}

/** Model-log hashes grouped by the agent named in the line, in call order. */
function hashesByAgent(lines: string[]): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const line of lines) {
    const hash = hashOf(line);
    const agent = ['CLOSING_ADVISOR', 'ACCRUALS'].find((code) => line.includes(code));
    if (hash && agent) {
      (groups[agent] ??= []).push(hash);
    }
  }
  return groups;
}

afterAll(() => {
  jest.restoreAllMocks();
});

describe('storyline replay: steps 1 and 2 of a run (scenes 1 and 2)', () => {
  let runId: string;
  let durationMs: number;
  let replay: RecordingModel;
  let live: RecordingModel;

  beforeAll(async () => {
    await test.data.reset();
    replay = recordingModel(new ReplayModelAdapter());
    live = throwingModel();
    ({ runId, durationMs } = await startTestRun({ start: { modelAdapters: { replay, live } } }));
  });

  it('ends step 1 DONE, step 2 NEEDS_DECISION and leaves steps 3, 4 and 5 NOT_STARTED (F-05 AC-6, R13)', async () => {
    expect(await stepStatuses(runId)).toEqual(['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED']);
  });

  it('posts documents 0100000001 to 0100000007 (F-05 AC-6, R1)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
  });

  it('posts every journal line with poster AGENT_ACCR_01 (F-05 AC-6, R9)', async () => {
    const posters = new Set((await journalOfRun(runId)).map((line) => line.postedBy));
    expect([...posters]).toEqual([ACCRUALS_USER]);
  });

  it('holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly (F-05 AC-6, R1, R5, R13)', async () => {
    const proposals = await proposalsOf(runId);
    expect(proposals).toHaveLength(1);
    expect(cents(proposals[0]?.amount)).toBe(4820000);
    expect(proposals[0]).toMatchObject({ status: 'PENDING', reasonCode: 'OVER_LIMIT' });
    expect(Boolean(proposals[0]?.isAnomaly)).toBe(true);
  });

  it('counts postingsAuto 7, postingsApproved 0 and blockersNow 6 (F-05 AC-6, R13)', async () => {
    const figures = await runFigures(runId);
    expect([figures.postingsAuto, figures.postingsApproved, Number(figures.blockersNow)]).toEqual([7, 0, 6]);
  });

  it('leaves the run WAITING_FOR_DECISION (F-05 AC-6, R13)', async () => {
    expect((await runRow(runId)).status).toBe('WAITING_FOR_DECISION');
  });

  it('ends the agent work in under 15 seconds (F-05 AC-8)', () => {
    expect(durationMs).toBeLessThan(15_000);
  });

  it('never calls the second model adapter registered next to the replay adapter (F-05 AC-9)', () => {
    expect(live.calls).toHaveLength(0);
    expect(replay.calls.length).toBeGreaterThan(0);
  });

  it.each(STORYLINE_DOCUMENTS.map((document, i) => [document, SEVEN_RECEIPTS[i]?.purchaseOrder ?? '', SEVEN_RECEIPTS[i]?.amount ?? '']))(
    'posts %s for receipt %s: 51000000 debit and 21900000 credit of %s EUR in 1010 (F-05 AC-24, R4)',
    async (document, purchaseOrder, amount) => {
      const lines = (await journalOfRun(runId)).filter((line) => line.documentNumber === document);
      const shape = lines
        .map((line) => ({
          glAccount: line.glAccount,
          debit: cents(line.debit),
          credit: cents(line.credit),
          companyCode: line.companyCode,
          reference: line.reference,
        }))
        .sort((a, b) => String(a.glAccount).localeCompare(String(b.glAccount)));
      expect(shape).toEqual([
        { glAccount: '21900000', debit: 0, credit: cents(amount), companyCode: '1010', reference: purchaseOrder },
        { glAccount: '51000000', debit: cents(amount), credit: 0, companyCode: '1010', reference: purchaseOrder },
      ]);
    },
  );

  it('dates every journal line 2026-10-31, the last day of period 10/2026 (F-05 AC-23, R4)', async () => {
    const dates = new Set((await journalOfRun(runId)).map((line) => String(line.postingDate)));
    expect([...dates]).toEqual(['2026-10-31']);
  });

  it('sends no permission snapshot and no part of it to the model (F-05 AC-31, R8)', async () => {
    const snapshot = String((await runRow(runId)).authSnapshot);
    for (const call of replay.calls) {
      const sent = serialisedRequest(call.request);
      expect(sent).not.toContain(snapshot);
      expect(sent).not.toMatch(/"companyCodes"|"actions"|authSnapshot/);
    }
  });

  it('sends no e-mail address to the model (F-05 AC-31, R8)', () => {
    for (const call of replay.calls) {
      expect(serialisedRequest(call.request)).not.toMatch(/\S+@\S+/);
    }
  });

  it('sends no run ID, idempotency key or other generated key to the model (F-05 AC-31, R8)', () => {
    for (const call of replay.calls) {
      const sent = serialisedRequest(call.request);
      expect(sent).not.toContain(runId);
      expect(sent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    }
  });

  it('sends no time stamp to the model (F-05 AC-31, R8)', () => {
    for (const call of replay.calls) {
      expect(serialisedRequest(call.request)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    }
  });

  it('sends no person name to the model other than the demo owner names of the seed (F-05 AC-31, R8)', () => {
    const owners = new Set(seedRows('sim-ClosingTasks.csv').map((row) => row.owner));
    const sentOwners = replay.calls.flatMap((call) =>
      [...serialisedRequest(call.request).matchAll(/"owner":"([^"]*)"/g)].map((match) => match[1] ?? ''),
    );
    expect(sentOwners.filter((owner) => !owners.has(owner))).toEqual([]);
    for (const call of replay.calls) {
      expect(serialisedRequest(call.request)).not.toMatch(/AGENT_[A-Z]+_\d+/);
    }
  });

  it('keeps one usage row per consumer with one call per stored response consumed and the sums of their stored tokens (F-05 AC-32, F-10 AC-20)', async () => {
    const usage = (await usageOf(runId))
      .map((row) => ({
        consumer: row.consumer,
        calls: Number(row.calls),
        inputTokens: Number(row.inputTokens),
        outputTokens: Number(row.outputTokens),
      }))
      .sort((a, b) => String(a.consumer).localeCompare(String(b.consumer)));
    expect(usage).toEqual([storedUsage('ACCRUALS'), storedUsage('CLOSING_ADVISOR')]);
  });

  it('posts receipt 4500001001 at 25,000.00 EUR without approval, at the limit (F-10 AC-19, R1)', async () => {
    const lines = (await journalOfRun(runId)).filter((line) => line.reference === '4500001001');
    expect(lines.map((line) => cents(line.debit) + cents(line.credit))).toEqual([2500000, 2500000]);
    expect((await proposalsOf(runId)).filter((row) => cents(row.amount) === 2500000)).toEqual([]);
  });

  it('holds 48,200.00 EUR above the limit for a decision instead of posting it (F-10 AC-19, R1)', async () => {
    expect((await pendingProposals(runId)).map((row) => cents(row.amount))).toEqual([4820000]);
    expect((await journalOfRun(runId)).filter((line) => cents(line.debit) === 4820000 || cents(line.credit) === 4820000)).toEqual([]);
  });

  it('ends the recorded replay of steps 1 and 2 in under 15 seconds (F-10 AC-19)', () => {
    expect(durationMs).toBeLessThan(15_000);
  });

  it('writes 10 activity entries, each DONE (F-05 AC-34, R13)', async () => {
    const activities = await activitiesOf(runId);
    expect(activities).toHaveLength(10);
    expect(activities.filter((row) => row.status !== 'DONE')).toEqual([]);
  });

  it('writes 7 posting entries, 1 proposal entry and 1 step result by ACCRUALS (F-05 AC-34, R13)', async () => {
    const accruals = (await activitiesOf(runId)).filter((row) => row.agent_code === 'ACCRUALS');
    const posted = textPattern('activity.posted');
    const held = textPattern('activity.held');
    const done = textPattern('activity.accrualsDone');
    expect(accruals).toHaveLength(9);
    expect(accruals.filter((row) => posted.test(String(row.text)))).toHaveLength(7);
    expect(accruals.filter((row) => held.test(String(row.text)))).toHaveLength(1);
    expect(accruals.filter((row) => done.test(String(row.text)))).toHaveLength(1);
  });

  it('writes 1 step result by CLOSING_ADVISOR (F-05 AC-34, R13)', async () => {
    const advisor = (await activitiesOf(runId)).filter((row) => row.agent_code === 'CLOSING_ADVISOR');
    expect(advisor).toHaveLength(1);
    expect(hasTextOf(advisor, 'activity.closingTasksRead')).toBe(true);
  });

  it('puts no figure into an activity text that is not in the ledger or the run (F-05 AC-34, R13)', async () => {
    const receipts = seedRows('sim-Receipts.csv');
    const proposals = await proposalsOf(runId);
    const amounts = [
      ...receipts.map((row) => cents(row.amount)),
      ...proposals.flatMap((row) => [row.amount, row.referenceAverage].filter((value) => value !== null && value !== undefined).map(cents)),
    ];
    const allowed = new Set<string>([
      ...(await documentsOfRun(runId)),
      ...receipts.flatMap((row) => [row.purchaseOrder ?? '', row.materialDocument ?? '']),
      ...amounts.flatMap((value) => [formatted(value), (value / 100).toFixed(2)]),
      '1010',
      '2026',
    ]);
    const tokens = (await activitiesOf(runId)).flatMap((row) => String(row.text).match(/\d+(?:[.,]\d+)*/g) ?? []);
    const unknown = tokens.filter((token) => !allowed.has(token) && !/^\d{1,2}$/.test(token));
    expect(unknown).toEqual([]);
  });

  it('writes START_RUN by controller with actor type HUMAN (F-05 AC-36)', async () => {
    const starts = actionEvents(await traceEvents(runId), 'START_RUN');
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ actor: 'controller', actorType: 'HUMAN' });
  });

  it('writes 17 TOOL_CALL events SUCCEEDED by AGENT_ACCR_01: 1 read of receipts, 8 builds, 8 posting requests (F-05 AC-36)', async () => {
    const events = await eventsBy(runId, ACCRUALS_USER);
    expect(toolCallEvents(events, 'SUCCEEDED')).toHaveLength(17);
    expect(toolCallEvents(events, 'SUCCEEDED', 'listUninvoicedReceipts')).toHaveLength(1);
    expect(toolCallEvents(events, 'SUCCEEDED', 'buildAccrualEntry')).toHaveLength(8);
    expect(toolCallEvents(events, 'SUCCEEDED', 'requestPosting')).toHaveLength(8);
  });

  it('writes one TOOL_CALL event SUCCEEDED by AGENT_CLOSE_01 for its read of the closing task list (F-05 AC-36)', async () => {
    const events = await eventsBy(runId, CLOSE_USER);
    expect(toolCallEvents(events, 'SUCCEEDED')).toHaveLength(1);
    expect(toolCallEvents(events, 'SUCCEEDED', 'listClosingTasks')).toHaveLength(1);
  });

  it('writes 7 POSTED and 1 APPROVAL_REQUESTED events by AGENT_ACCR_01 (F-05 AC-36)', async () => {
    const events = await eventsBy(runId, ACCRUALS_USER);
    expect([actionEvents(events, 'POSTED').length, actionEvents(events, 'APPROVAL_REQUESTED').length]).toEqual([7, 1]);
  });

  it('writes COMPLETE_STEP for step 1 by AGENT_CLOSE_01 and for step 2 by AGENT_ACCR_01 (F-05 AC-36)', async () => {
    const closing = actionEvents(await eventsBy(runId, CLOSE_USER), 'COMPLETE_STEP');
    const accruals = actionEvents(await eventsBy(runId, ACCRUALS_USER), 'COMPLETE_STEP');
    expect(closing.map((event) => String(event.text))).toEqual([expect.stringContaining('Read closing task list')]);
    expect(accruals.map((event) => String(event.text))).toEqual([expect.stringContaining('Post accruals')]);
  });

  it('writes no TOOL_CALL event FAILED (F-05 AC-36)', async () => {
    expect(toolCallEvents(await traceEvents(runId), 'FAILED')).toEqual([]);
  });

  it('writes no agent event with actor type HUMAN (F-05 AC-36)', async () => {
    const agentEvents = (await traceEvents(runId)).filter((event) => String(event.actor).startsWith('AGENT_'));
    expect(agentEvents.length).toBeGreaterThan(0);
    expect(agentEvents.filter((event) => event.actorType !== 'AGENT')).toEqual([]);
  });

  it('sets the outcome on every TOOL_CALL event and leaves it empty on every other event (F-05 AC-37)', async () => {
    const events = await traceEvents(runId);
    expect(events.filter((event) => event.actionName === 'TOOL_CALL' && !['SUCCEEDED', 'FAILED'].includes(String(event.outcome)))).toEqual(
      [],
    );
    expect(events.filter((event) => event.actionName !== 'TOOL_CALL' && (event.outcome ?? null) !== null)).toEqual([]);
  });

  describe('then the controller approves the 48,200.00 EUR proposal (F-04 lifecycle)', () => {
    let documentNumber: unknown;

    beforeAll(async () => {
      const approved = await approveProposal(await pendingId(runId), CONTROLLER, NOW);
      documentNumber = approved.documentNumber;
    });

    it('posts document 0100000008 (F-05 AC-7, R13)', () => {
      expect(documentNumber).toBe('0100000008');
    });

    it('posts document 0100000008 after the approval: 8 postings, 7 without a human decision (F-10 AC-19, R1)', async () => {
      const figures = await runFigures(runId);
      expect([documentNumber, figures.postingsAuto + figures.postingsApproved, figures.postingsAuto]).toEqual(['0100000008', 8, 7]);
    });

    it('counts postingsAuto 7 and postingsApproved 1: 8 postings, 7 without a human decision (F-05 AC-7, R13)', async () => {
      const figures = await runFigures(runId);
      expect([figures.postingsAuto, figures.postingsApproved]).toEqual([7, 1]);
    });

    it('sets the run back to RUNNING: nothing pending, no failed step (F-05 AC-7, R13)', async () => {
      expect((await runRow(runId)).status).toBe('RUNNING');
    });

    describe('then a second run is started without reloading the seed (decision 4)', () => {
      let secondRunId: string;

      beforeAll(async () => {
        ({ runId: secondRunId } = await startTestRun());
      });

      it('has no replay miss although the tool results hold other document numbers (F-05 AC-12)', async () => {
        const activities = await activitiesOf(secondRunId);
        expect(activities.filter((row) => row.status === 'FAILED')).toEqual([]);
        expect(hasTextOf(activities, 'model.replayMiss')).toBe(false);
      });

      it('posts documents 0100000009 to 0100000015 for the second run (F-05 AC-12)', async () => {
        expect(await documentsOfRun(secondRunId)).toEqual([
          '0100000009',
          '0100000010',
          '0100000011',
          '0100000012',
          '0100000013',
          '0100000014',
          '0100000015',
        ]);
      });

      it('holds one PENDING proposal of 48,200.00 EUR in the second run (F-05 AC-12)', async () => {
        const pending = await pendingProposals(secondRunId);
        expect(pending.map((row) => cents(row.amount))).toEqual([4820000]);
      });
    });
  });
});

describe('storyline replay: prompt hash log of two runs on a freshly loaded seed (decision 4)', () => {
  let first: string[];
  let second: string[];

  beforeAll(async () => {
    await test.data.reset();
    first = captureLog('model');
    await startTestRun();
    jest.restoreAllMocks();
    await test.data.reset();
    second = captureLog('model');
    await startTestRun();
    jest.restoreAllMocks();
  });

  it('writes one log entry with a hash for each of the 6 model calls (F-05 AC-13)', () => {
    expect(first.filter((line) => hashOf(line) !== undefined)).toHaveLength(6);
  });

  it('names the agent in each log entry: 2 for CLOSING_ADVISOR and 4 for ACCRUALS (F-05 AC-13)', () => {
    const groups = hashesByAgent(first);
    expect([groups.CLOSING_ADVISOR?.length, groups.ACCRUALS?.length]).toEqual([2, 4]);
  });

  it('gives the same hashes in both runs (F-05 AC-13)', () => {
    expect(hashesByAgent(second)).toEqual(hashesByAgent(first));
  });
});

describe('storyline replay without the response for accruals, step 2, call 3 (R7)', () => {
  let runId: string;
  let live: RecordingModel;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    const responses = storedResponses().filter(
      (response) => !(response.consumer === 'ACCRUALS' && response.stepSeqNo === 2 && response.callNo === 3),
    );
    live = throwingModel();
    ({ runId } = await startTestRun({ start: { modelAdapters: { replay: new ReplayModelAdapter(responses), live } } }));
    events = await eventsBy(runId, ACCRUALS_USER);
  });

  it('ends step 2 FAILED (F-05 AC-14, R7)', async () => {
    expect((await stepStatuses(runId))[1]).toBe('FAILED');
  });

  it('writes an activity entry stating that no stored response exists for that call (F-05 AC-14, R7)', async () => {
    const failed = (await activitiesOf(runId)).filter((row) => row.status === 'FAILED');
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'model.replayMiss')).toBe(true);
  });

  it('calls no other model adapter (F-05 AC-14, R7)', () => {
    expect(live.calls).toHaveLength(0);
  });

  it('makes no posting (F-05 AC-14, R7)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('keeps the 9 TOOL_CALL events of calls 1 and 2 and writes no event for the miss (F-05 AC-14, R7)', () => {
    expect(toolCallEvents(events, 'SUCCEEDED')).toHaveLength(9);
    expect(events).toHaveLength(9);
  });

  it('still ends step 1 DONE (F-05 AC-14, R7)', async () => {
    expect((await stepStatuses(runId))[0]).toBe('DONE');
  });

  it('adds neither a call nor tokens for the missing response: ACCRUALS counts calls 1 and 2 with their stored tokens (F-10 AC-21, R7)', async () => {
    const row = (await usageOf(runId)).find((entry) => entry.consumer === 'ACCRUALS');
    const consumed = storedResponses().filter((response) => response.consumer === 'ACCRUALS' && response.callNo <= 2);
    expect({ calls: Number(row?.calls), inputTokens: Number(row?.inputTokens), outputTokens: Number(row?.outputTokens) }).toEqual({
      calls: 2,
      inputTokens: consumed.reduce((sum, response) => sum + tokensOf(response).input, 0),
      outputTokens: consumed.reduce((sum, response) => sum + tokensOf(response).output, 0),
    });
  });
});
