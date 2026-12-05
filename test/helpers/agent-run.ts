import cds from '@sap/cds';
import type { StartInput, StartOptions } from '../../srv/orchestrator/run-start';
import { startRun } from '../../srv/orchestrator/run-start';
import { snapshotForController } from '../../srv/policy/permission-check';
import { serviceTexts } from '../fixtures/seed-files';
import { COMPANY_CODE, NOW, PERIOD, createRun, traceEvents } from './close-run';
import type { Row } from './seed';
import { readRows } from './seed';

/**
 * Helpers of the F-05 tests: start a run as the demo controller with a fixed clock and wait for its agent work,
 * create a run with the five plan steps for single-step tests, and read steps, activity, usage, trace and journal.
 * They live apart from close-run.ts so that the F-04 tests keep compiling while the F-05 modules do not exist yet.
 */

export const GOAL = 'Close October for company code 1010 and show me what is blocking';

/** The plan of AC-5: seqNo, title and agent code. */
export const PLAN: { seqNo: number; title: string; agentCode: string | null }[] = [
  { seqNo: 1, title: 'Read closing task list', agentCode: 'CLOSING_ADVISOR' },
  { seqNo: 2, title: 'Post accruals', agentCode: 'ACCRUALS' },
  { seqNo: 3, title: 'Reconcile intercompany', agentCode: 'INTERCOMPANY' },
  { seqNo: 4, title: 'Match unapplied cash', agentCode: 'CASH_MATCHING' },
  { seqNo: 5, title: 'Summarise close status', agentCode: null },
];

/** Documents of the seven automatic accruals of the storyline (AC-6). */
export const STORYLINE_DOCUMENTS = ['0100000001', '0100000002', '0100000003', '0100000004', '0100000005', '0100000006', '0100000007'];

/** Purchase orders and amounts of the seven receipts at or below the limit, in seed order (AC-24). */
export const SEVEN_RECEIPTS: { purchaseOrder: string; amount: string }[] = [
  { purchaseOrder: '4500001001', amount: '25000.00' },
  { purchaseOrder: '4500001002', amount: '4800.00' },
  { purchaseOrder: '4500001003', amount: '7350.00' },
  { purchaseOrder: '4500001004', amount: '9900.00' },
  { purchaseOrder: '4500001005', amount: '12750.00' },
  { purchaseOrder: '4500001006', amount: '3260.00' },
  { purchaseOrder: '4500001007', amount: '18600.00' },
];

export const ACCRUALS_USER = 'AGENT_ACCR_01';
export const CLOSE_USER = 'AGENT_CLOSE_01';

/** The start input of the criteria: 1010, 10/2026, the goal text, the demo controller with 1010 and 1710. */
export function startInput(companyCodes: string[] = ['1010', '1710']): StartInput {
  return { companyCode: COMPANY_CODE, fiscalPeriod: PERIOD, goalText: GOAL, user: { id: 'controller', companyCodes } };
}

/** Starts a run with the fixed clock, waits for its agent work, and returns its ID and the wall time of the agent work. */
export async function startTestRun(
  options: { companyCodes?: string[]; start?: StartOptions } = {},
): Promise<{ runId: string; durationMs: number }> {
  const began = Date.now();
  const { runId, settled } = await startRun(startInput(options.companyCodes), { now: () => NOW, ...options.start });
  await settled;
  return { runId, durationMs: Date.now() - began };
}

/**
 * Inserts a RUNNING run of 1010, 10/2026 with the given snapshot company codes and the five NOT_STARTED plan steps
 * of AC-5, without starting any agent, for tests that drive one step through runAgentStep.
 */
export async function createPlannedRun(companyCodes: string[] = ['1010', '1710']): Promise<string> {
  const runId = await createRun({ authSnapshot: snapshotForController('controller', companyCodes) });
  await cds.run(cds.ql.UPDATE.entity('closeworkspace.Runs').set({ blockersAtStart: 5, blockersNow: 5 }).where({ ID: runId }));
  await cds.run(
    cds.ql.INSERT.into('closeworkspace.PlanSteps').entries(
      PLAN.map((step) => ({
        ID: cds.utils.uuid(),
        run_ID: runId,
        seqNo: step.seqNo,
        title: step.title,
        agent_code: step.agentCode,
        status: 'NOT_STARTED',
      })),
    ),
  );
  return runId;
}

/** The run row. */
export async function runRow(runId: string): Promise<Row> {
  const row = (await readRows('closeworkspace.Runs', { ID: runId }))[0];
  if (!row) {
    throw new Error(`No run ${runId}`);
  }
  return row;
}

/** The plan steps of a run by seqNo. */
export async function stepsOf(runId: string): Promise<Row[]> {
  const rows = await readRows('closeworkspace.PlanSteps', { run_ID: runId });
  return [...rows].sort((a, b) => Number(a.seqNo) - Number(b.seqNo));
}

/** The statuses of the plan steps of a run, by seqNo. */
export async function stepStatuses(runId: string): Promise<string[]> {
  return (await stepsOf(runId)).map((step) => String(step.status));
}

/** The status of one plan step. */
export async function stepStatus(runId: string, seqNo: number): Promise<string> {
  const step = (await stepsOf(runId)).find((row) => Number(row.seqNo) === seqNo);
  return String(step?.status);
}

/** The activity entries (AgentActions) of a run, oldest first. */
export async function activitiesOf(runId: string): Promise<Row[]> {
  const rows = await readRows('closeworkspace.AgentActions', { run_ID: runId });
  return [...rows].sort(
    (a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)) || String(a.createdAt).localeCompare(String(b.createdAt)),
  );
}

/** The FAILED activity entries of a run. */
export async function failedActivities(runId: string): Promise<Row[]> {
  return (await activitiesOf(runId)).filter((row) => row.status === 'FAILED');
}

/** The model usage rows of a run. */
export async function usageOf(runId: string): Promise<Row[]> {
  return readRows('closeworkspace.ModelUsageStats', { run_ID: runId });
}

/** The number of counted model calls of a run and consumer; 0 when there is no row. */
export async function usageCalls(runId: string, consumer: string): Promise<number> {
  const rows = (await usageOf(runId)).filter((row) => row.consumer === consumer);
  return rows.reduce((sum, row) => sum + Number(row.calls ?? 0), 0);
}

/** The trace events of a run by one actor, oldest first. */
export async function eventsBy(runId: string, actor: string): Promise<Row[]> {
  return (await traceEvents(runId)).filter((row) => row.actor === actor);
}

/** The TOOL_CALL events among the given ones, optionally of one outcome and one tool (the tool is named in the text). */
export function toolCallEvents(events: Row[], outcome?: 'SUCCEEDED' | 'FAILED', tool?: string): Row[] {
  return events.filter(
    (row) =>
      row.actionName === 'TOOL_CALL' &&
      (outcome === undefined || row.outcome === outcome) &&
      (tool === undefined || String(row.text ?? '').includes(tool)),
  );
}

/** The events with the given action. */
export function actionEvents(events: Row[], actionName: string): Row[] {
  return events.filter((row) => row.actionName === actionName);
}

/** The journal lines posted for a run (idempotency key `<runId>:...`, F-04). */
export async function journalOfRun(runId: string): Promise<Row[]> {
  return (await readRows('sim.JournalEntries')).filter((row) => String(row.idempotencyKey ?? '').startsWith(`${runId}:`));
}

/** The distinct document numbers posted for a run, sorted. */
export async function documentsOfRun(runId: string): Promise<string[]> {
  return [...new Set((await journalOfRun(runId)).map((row) => String(row.documentNumber)))].sort();
}

/** The PENDING proposals of a run. */
export async function pendingProposals(runId: string): Promise<Row[]> {
  return readRows('closeworkspace.Proposals', { run_ID: runId, status: 'PENDING' });
}

/** Row counts of runs, plan steps and trace events, for "nothing was created" checks (AC-33). */
export async function creationCounts(): Promise<{ runs: number; steps: number; events: number }> {
  return {
    runs: (await readRows('closeworkspace.Runs')).length,
    steps: (await readRows('closeworkspace.PlanSteps')).length,
    events: (await readRows('closeworkspace.TraceEvents')).length,
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A pattern for the service text of a key, with every placeholder as a wildcard: shows that a stored text was
 * rendered from that key whatever its arguments. Fails when the key does not exist in srv/_i18n.
 */
export function textPattern(key: string): RegExp {
  const template = serviceTexts().get(key);
  if (template === undefined) {
    throw new Error(`No service text for key ${key} in srv/_i18n/i18n.properties`);
  }
  const parts = template.split(/\{\d+\}/).map(escapeRegExp);
  return new RegExp(parts.join('[\\s\\S]*?'));
}

/** Whether one of the rows has a text rendered from the key. */
export function hasTextOf(rows: Row[], key: string): boolean {
  const pattern = textPattern(key);
  return rows.some((row) => pattern.test(String(row.text ?? '')));
}

/** Advances fake timers in small steps and lets real I/O callbacks run in between (setImmediate is not faked). */
export async function advanceTime(ms: number, stepMs = 250): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
    await jest.advanceTimersByTimeAsync(Math.min(stepMs, ms - elapsed));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Fake timers as the plan prescribes: CAP and SQLite keep working. */
export function useFakeClock(): void {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
}

/** Captures every log line of a cds.log module, as text, until jest.restoreAllMocks. */
export function captureLog(module: string): string[] {
  const lines: string[] = [];
  const logger = cds.log(module) as unknown as Record<string, unknown>;
  for (const level of ['trace', 'debug', 'info', 'log', 'warn', 'error']) {
    if (typeof logger[level] === 'function') {
      jest.spyOn(logger as Record<string, (...args: unknown[]) => void>, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
      });
    }
  }
  return lines;
}

/** The 64-character hex hash of a log line, if any. */
export function hashOf(line: string): string | undefined {
  return /\b[0-9a-f]{64}\b/.exec(line)?.[0];
}
