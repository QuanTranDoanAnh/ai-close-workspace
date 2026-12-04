/** Key figures of a run (R13): recounts the blockers and applies one event. Runs in the caller's transaction. */
import cds from '@sap/cds';
import { bindPorts } from '../adapters/index';
import type { PortMode } from '../adapters/index';
import type { KeyFigureEvent, KeyFigures } from '../impact/key-figures';
import { countBlockers, nextKeyFigures } from '../impact/key-figures';

type Row = Record<string, unknown>;

async function count(entity: string, where: Record<string, unknown>): Promise<number> {
  const rows: unknown = await cds.run(cds.ql.SELECT.from(entity).columns('ID').where(where));
  return Array.isArray(rows) ? rows.length : 0;
}

/** Pending proposals plus open handoffs of the run plus open closing tasks of its period (open question 8). */
async function blockersOf(run: Row): Promise<number> {
  const runId = String(run.ID);
  const tasks = await bindPorts(String(run.mode) as PortMode).closingTasks.listClosingTasks(
    String(run.companyCode),
    String(run.fiscalPeriod),
  );
  return countBlockers({
    pendingProposals: await count('closeworkspace.Proposals', { run_ID: runId, status: 'PENDING' }),
    openHandoffs: await count('closeworkspace.Handoffs', { run_ID: runId, status: { '!=': 'RESOLVED' } }),
    openClosingTasks: tasks.filter((task) => task.isOpen).length,
  });
}

function figuresOf(run: Row): KeyFigures {
  return {
    postingsAuto: Number(run.postingsAuto ?? 0),
    postingsApproved: Number(run.postingsApproved ?? 0),
    blockersNow: Number(run.blockersNow ?? 0),
    changeCounter: Number(run.changeCounter ?? 0),
  };
}

/** Applies one event to the run's key figures and stores them (R13). */
export async function applyKeyFigureEvent(runId: string, event: KeyFigureEvent): Promise<void> {
  const run = (await cds.run(cds.ql.SELECT.one.from('closeworkspace.Runs').where({ ID: runId }))) as Row | undefined;
  if (!run) {
    return;
  }
  const next = nextKeyFigures(figuresOf(run), event, await blockersOf(run));
  await cds.run(
    cds.ql.UPDATE.entity('closeworkspace.Runs')
      .set({ ...next })
      .where({ ID: runId }),
  );
}
