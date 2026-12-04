import path from 'node:path';
import cds from '@sap/cds';

/** Project root, the folder that holds db/ and srv/. */
export const ROOT = path.join(__dirname, '..', '..');

/** The parts of a CSN element the model tests read. */
export interface CsnElement {
  type?: string;
  target?: string;
  key?: boolean;
  precision?: number;
  scale?: number;
  cardinality?: { max?: number | string };
  enum?: Record<string, unknown>;
  '@title'?: string;
}

/** The parts of a CSN definition the model tests read. */
export interface CsnDefinition {
  kind: string;
  type?: string;
  enum?: Record<string, unknown>;
  elements?: Record<string, CsnElement>;
  $location?: { file?: string };
  projection?: { from?: { ref?: string[] } };
  query?: { SELECT?: { from?: { ref?: string[] } } };
}

export interface Csn {
  definitions: Record<string, CsnDefinition>;
}

/** The 15 domain entities of the F-02 scope list. */
export const DOMAIN_ENTITIES = [
  'Runs',
  'Messages',
  'PlanSteps',
  'AgentActions',
  'Proposals',
  'ProposalLines',
  'EvidenceItems',
  'Handoffs',
  'ScheduledChecks',
  'Signals',
  'TraceEvents',
  'Agents',
  'ModelUsageStats',
  'MappingEntries',
  'Settings',
];

/** Elements supplied by cuid and managed, which carry no own label. */
export const TECHNICAL_ELEMENTS = ['ID', 'createdAt', 'createdBy', 'modifiedAt', 'modifiedBy'];

/** Loads db/ and srv/ as cds.load does: inferred CSN, without generated foreign keys. */
export async function loadModel(): Promise<Csn> {
  const csn = await cds.load([path.join(ROOT, 'db'), path.join(ROOT, 'srv')]);
  return csn as unknown as Csn;
}

/** Compiles the loaded model for Node.js, which adds the generated foreign keys such as run_ID. */
export function compileForNodejs(csn: Csn): Csn {
  return cds.compile.for.nodejs(csn as unknown as Parameters<typeof cds.compile.for.nodejs>[0]) as unknown as Csn;
}

/** Simple names of the entities directly in a namespace, for example 'Runs' for 'closeworkspace.Runs'. */
export function entityNames(csn: Csn, namespace: string): string[] {
  const prefix = `${namespace}.`;
  return Object.entries(csn.definitions)
    .filter(([name, def]) => def.kind === 'entity' && name.startsWith(prefix) && !name.slice(prefix.length).includes('.'))
    .map(([name]) => name.slice(prefix.length))
    .sort();
}

/** Returns the elements of an entity, failing with a clear message when the entity is missing. */
export function elementsOf(csn: Csn, entity: string): Record<string, CsnElement> {
  const def = csn.definitions[entity];
  if (!def?.elements) {
    throw new Error(`Entity ${entity} is not defined in the model`);
  }
  return def.elements;
}

/** Location file of a definition with forward slashes, for example 'db/types.cds'. */
export function locationFile(def: CsnDefinition | undefined): string {
  return (def?.$location?.file ?? '').replace(/\\/g, '/');
}
