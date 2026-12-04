import cds from '@sap/cds';
import type { ClosingTask, ClosingTaskPort } from '../../ports/closing-task.port';

type Row = Record<string, unknown>;

const COLUMNS = ['ID', 'companyCode', 'fiscalPeriod', 'seqNo', 'title', 'owner', 'ownerTeam', 'isOpen', 'predecessor_ID'];

/** Maps one sim.ClosingTasks row to the port shape, values unchanged. */
function toClosingTask(row: Row): ClosingTask {
  const predecessor = row.predecessor_ID;
  return {
    id: String(row.ID),
    companyCode: String(row.companyCode),
    fiscalPeriod: String(row.fiscalPeriod),
    seqNo: Number(row.seqNo),
    title: String(row.title ?? ''),
    owner: String(row.owner ?? ''),
    ownerTeam: String(row.ownerTeam ?? ''),
    isOpen: row.isOpen === true || row.isOpen === 1,
    predecessorId: typeof predecessor === 'string' && predecessor !== '' ? predecessor : null,
  };
}

/** ClosingTaskPort over the simulated store sim.ClosingTasks (AD-05). Reads only. */
export class SimClosingTaskAdapter implements ClosingTaskPort {
  async listClosingTasks(companyCode: string, fiscalPeriod: string): Promise<ClosingTask[]> {
    let result: unknown;
    try {
      result = await cds.run(
        cds.ql.SELECT.from('sim.ClosingTasks')
          .columns(...COLUMNS)
          .where({ companyCode, fiscalPeriod })
          .orderBy('seqNo'),
      );
    } catch (error) {
      throw new Error(`ClosingTaskPort: the closing tasks could not be read: ${(error as Error).message}`, { cause: error });
    }
    if (!Array.isArray(result)) {
      throw new Error('ClosingTaskPort: the simulated store returned no list of closing tasks');
    }
    return (result as Row[]).map(toClosingTask);
  }
}
