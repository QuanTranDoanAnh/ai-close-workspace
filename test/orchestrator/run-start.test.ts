import cds from '@sap/cds';
import * as runFigures from '../../srv/orchestrator/run-figures';
import { startRun } from '../../srv/orchestrator/run-start';
import { parsePermissionSnapshot } from '../../srv/policy/permission-check';
import { PLAN, creationCounts, runRow, startInput, stepsOf } from '../helpers/agent-run';
import { NOW, setSetting, traceEvents } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';

const test = cds.test(ROOT);

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('startRun: the state when the start returns (architecture 5.2, 9)', () => {
  let runId: string;
  let settled: Promise<void>;
  let run: Row;
  let stepStatusesAtReturn: string[];
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    const started = await startRun(startInput(), { now: () => NOW });
    runId = started.runId;
    settled = started.settled;
    stepStatusesAtReturn = (await stepsOf(runId)).map((step) => String(step.status));
    run = await runRow(runId);
    events = await traceEvents(runId);
  });

  afterAll(async () => {
    await settled;
  });

  it('returns before any agent step has ended (F-05 AC-4)', () => {
    expect(stepStatusesAtReturn.filter((status) => ['DONE', 'NEEDS_DECISION', 'FAILED'].includes(status))).toEqual([]);
  });

  it('stores the run with status RUNNING (F-05 AC-4)', () => {
    expect(run.status).toBe('RUNNING');
  });

  it('stores mode SIMULATED from the setting MODE and scenario CLOSE_STATUS (F-05 AC-4)', () => {
    expect([run.mode, run.scenario]).toEqual(['SIMULATED', 'CLOSE_STATUS']);
  });

  it('stores company code 1010, period 10/2026 and the goal text (F-05 AC-4)', () => {
    expect([run.companyCode, run.fiscalPeriod, run.goalText]).toEqual([
      '1010',
      '10/2026',
      'Close October for company code 1010 and show me what is blocking',
    ]);
  });

  it('stores startedBy controller (F-05 AC-4)', () => {
    expect(run.startedBy).toBe('controller');
  });

  it('stores a permission snapshot of controller with company codes 1010 and 1710 (F-05 AC-4, R9)', () => {
    const snapshot = parsePermissionSnapshot(run.authSnapshot as string | null | undefined);
    expect(snapshot?.user).toBe('controller');
    expect([...(snapshot?.companyCodes ?? [])].sort()).toEqual(['1010', '1710']);
  });

  it('counts 5 blockers at start and now: 5 of 42 closing tasks open (F-05 AC-4)', () => {
    expect([Number(run.blockersAtStart), Number(run.blockersNow)]).toEqual([5, 5]);
  });

  it('writes one START_RUN event by controller with actor type HUMAN and no outcome (F-05 AC-4)', () => {
    const starts = events.filter((event) => event.actionName === 'START_RUN');
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ actor: 'controller', actorType: 'HUMAN' });
    expect(starts[0]?.outcome ?? null).toBeNull();
  });

  it('creates exactly five plan steps with seqNo 1 to 5 (F-05 AC-5)', async () => {
    expect((await stepsOf(runId)).map((step) => Number(step.seqNo))).toEqual([1, 2, 3, 4, 5]);
  });

  it('titles the steps Read closing task list, Post accruals, Reconcile intercompany, Match unapplied cash, Summarise close status (F-05 AC-5)', async () => {
    expect((await stepsOf(runId)).map((step) => step.title)).toEqual(PLAN.map((step) => step.title));
  });

  it('assigns CLOSING_ADVISOR, ACCRUALS, INTERCOMPANY, CASH_MATCHING and no agent to steps 1 to 5 (F-05 AC-5)', async () => {
    expect((await stepsOf(runId)).map((step) => step.agent_code ?? null)).toEqual(PLAN.map((step) => step.agentCode));
  });
});

describe('startRun: changeCounter (architecture 9)', () => {
  let counterAtReturn: number;
  let counterAfterWork: number;
  let figureEvents: string[];

  beforeAll(async () => {
    await test.data.reset();
    const spy = jest.spyOn(runFigures, 'applyKeyFigureEvent');
    const { runId, settled } = await startRun(startInput(), { now: () => NOW });
    counterAtReturn = Number((await runRow(runId)).changeCounter);
    await settled;
    counterAfterWork = Number((await runRow(runId)).changeCounter);
    figureEvents = spy.mock.calls.filter(([id]) => id === runId).map(([, event]) => String(event));
  });

  it('is higher after the agent work than when the start returns (F-05 AC-35)', () => {
    expect(counterAfterWork).toBeGreaterThan(counterAtReturn);
  });

  it('is raised once for each of the 7 automatic postings (F-05 AC-35)', () => {
    expect(figureEvents.filter((event) => event === 'AUTO_POSTED')).toHaveLength(7);
  });

  it('is raised for every step status change and every activity entry: at least 4 step changes and 10 entries (F-05 AC-35)', () => {
    expect(figureEvents.filter((event) => event === 'STATE_CHANGED').length).toBeGreaterThanOrEqual(14);
  });
});

describe.each([
  ['missing', undefined],
  ['empty', ''],
  ['maybe', 'maybe'],
  ['false', 'false'],
])('startRun with setting SCRIPTED %s (decision 9)', (_label, value) => {
  let before: { runs: number; steps: number; events: number };
  let failure: unknown;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', value);
    before = await creationCounts();
    failure = await failureOf(startRun(startInput(), { now: () => NOW }));
  });

  afterAll(async () => {
    await setSetting('SCRIPTED', 'true');
  });

  it('refuses the start with status 400 (F-05 AC-33)', () => {
    expect(failure).toMatchObject({ name: 'RequestError', status: 400 });
  });

  it('names the setting SCRIPTED and says to set it to true (F-05 AC-33)', () => {
    const message = String((failure as { message?: unknown } | undefined)?.message);
    expect(message).toContain('SCRIPTED');
    expect(message).toMatch(/\btrue\b/);
  });

  it('creates no run, no plan step and no trace event (F-05 AC-33)', async () => {
    expect(await creationCounts()).toEqual(before);
  });
});
