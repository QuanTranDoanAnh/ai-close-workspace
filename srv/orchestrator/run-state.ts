/** Writers of run and step status (architecture 7.5; F-05 decision 5). Run in the caller's transaction. */
import cds from '@sap/cds';
import type { RunStatus, StepStatus } from '../policy/run-state';
import { deriveRunStatus } from '../policy/run-state';
import { applyKeyFigureEvent } from './run-figures';

type Row = Record<string, unknown>;

async function rowsOf(entity: string, where: Record<string, unknown>, column: string): Promise<Row[]> {
  const rows: unknown = await cds.run(cds.ql.SELECT.from(entity).columns(column).where(where));
  return Array.isArray(rows) ? (rows as Row[]) : [];
}

/** Derives the run status from its steps and pending proposals; on a change stores it and raises changeCounter. */
export async function refreshRunStatus(runId: string): Promise<void> {
  const run = (await cds.run(cds.ql.SELECT.one.from('closeworkspace.Runs').columns('status').where({ ID: runId }))) as Row | undefined;
  if (!run) {
    return;
  }
  const steps = (await rowsOf('closeworkspace.PlanSteps', { run_ID: runId }, 'status')).map((row) => String(row.status) as StepStatus);
  const pending = await rowsOf('closeworkspace.Proposals', { run_ID: runId, status: 'PENDING' }, 'ID');
  const current = String(run.status) as RunStatus;
  const next = deriveRunStatus({ current, steps, pendingProposals: pending.length });
  if (next !== current) {
    await cds.run(cds.ql.UPDATE.entity('closeworkspace.Runs').set({ status: next }).where({ ID: runId }));
    await applyKeyFigureEvent(runId, 'STATE_CHANGED');
  }
}

/** Sets the status of a plan step and raises the run's changeCounter. */
export async function setStepStatus(input: { runId: string; stepId: string; status: StepStatus }): Promise<void> {
  await cds.run(cds.ql.UPDATE.entity('closeworkspace.PlanSteps').set({ status: input.status }).where({ ID: input.stepId }));
  await applyKeyFigureEvent(input.runId, 'STATE_CHANGED');
}
