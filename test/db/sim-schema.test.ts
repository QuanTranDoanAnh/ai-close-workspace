import type { Csn, CsnDefinition } from '../helpers/model';
import { compileForNodejs, entityNames, loadModel } from '../helpers/model';

let csn: Csn;

beforeAll(async () => {
  csn = await loadModel();
});

/** The entity a service entity is a projection on, from its projection or query. */
function sourceOf(def: CsnDefinition): string | undefined {
  return def.projection?.from?.ref?.[0] ?? def.query?.SELECT?.from?.ref?.[0];
}

describe('simulated-mode model (db/sim-schema.cds)', () => {
  it('defines exactly the six entities of namespace sim (F-02 AC-4)', () => {
    expect(entityNames(csn, 'sim')).toEqual(
      ['AccrualHistoryEntries', 'BankLines', 'ClosingTasks', 'JournalEntries', 'OpenItems', 'Receipts'].sort(),
    );
  });

  it('exposes no sim entity in any service (F-02 AC-4)', () => {
    const compiled = compileForNodejs(csn);
    const services = Object.entries(compiled.definitions)
      .filter(([, def]) => def.kind === 'service')
      .map(([name]) => `${name}.`);
    const exposedSim = Object.entries(compiled.definitions)
      .filter(([name, def]) => def.kind === 'entity' && services.some((service) => name.startsWith(service)))
      .filter(([, def]) => (sourceOf(def) ?? '').startsWith('sim.'))
      .map(([name]) => name);
    expect(services).toHaveLength(3);
    expect(entityNames(csn, 'sim')).toHaveLength(6);
    expect(exposedSim).toEqual([]);
  });
});
