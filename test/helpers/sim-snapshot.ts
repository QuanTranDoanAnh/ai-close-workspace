import type { Row } from './seed';
import { readRows } from './seed';

/** The six entities of the simulated store (db/sim-schema.cds). */
export const SIM_ENTITIES = [
  'sim.ClosingTasks',
  'sim.Receipts',
  'sim.AccrualHistoryEntries',
  'sim.OpenItems',
  'sim.BankLines',
  'sim.JournalEntries',
];

/** All rows and all columns of the given sim entities, each entity sorted by ID, for before-and-after comparisons. */
export async function simSnapshot(entities: string[] = SIM_ENTITIES): Promise<Record<string, Row[]>> {
  const snapshot: Record<string, Row[]> = {};
  for (const entity of entities) {
    const rows = await readRows(entity);
    snapshot[entity] = [...rows].sort((a, b) => String(a.ID).localeCompare(String(b.ID)));
  }
  return snapshot;
}
