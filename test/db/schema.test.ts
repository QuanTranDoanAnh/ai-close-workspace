import type { Csn } from '../helpers/model';
import { DOMAIN_ENTITIES, elementsOf, entityNames, loadModel, locationFile } from '../helpers/model';

const NS = 'closeworkspace';

/** The enum table of the F-02 scope, with the F-04 additions (TraceAction, PNL_ACCOUNT_RANGES; F-04 decision 7) and the F-05 additions (TOOL_CALL, TraceEvents.outcome; F-05 decision 10). */
const ENUMS: { entity: string; element: string; values: string[] }[] = [
  { entity: 'Runs', element: 'status', values: ['PLANNING', 'RUNNING', 'WAITING_FOR_DECISION', 'COMPLETED', 'FAILED'] },
  { entity: 'Runs', element: 'mode', values: ['LIVE', 'SIMULATED'] },
  { entity: 'Runs', element: 'scenario', values: ['CLOSE_STATUS'] },
  { entity: 'Messages', element: 'role', values: ['USER', 'ASSISTANT', 'SIGNAL'] },
  {
    entity: 'Messages',
    element: 'intent',
    values: [
      'START_CLOSE_RUN',
      'ASK_BLOCKERS',
      'EXPLAIN_PROPOSAL',
      'SHOW_EVIDENCE',
      'REQUEST_DECISION',
      'SUMMARISE',
      'SCHEDULE_CHECK',
      'OUT_OF_SCOPE',
    ],
  },
  {
    entity: 'PlanSteps',
    element: 'status',
    values: ['NOT_STARTED', 'IN_PROGRESS', 'NEEDS_DECISION', 'HANDED_OVER', 'DONE', 'REJECTED_RETURNED', 'READY', 'FAILED'],
  },
  { entity: 'AgentActions', element: 'status', values: ['IN_PROGRESS', 'DONE', 'FAILED'] },
  { entity: 'Proposals', element: 'status', values: ['PENDING', 'APPROVED', 'REJECTED', 'POSTED', 'REVERSED'] },
  { entity: 'Proposals', element: 'reasonCode', values: ['OVER_LIMIT', 'SECOND_COMPANY_CODE', 'NO_UNIQUE_MATCH'] },
  { entity: 'Handoffs', element: 'status', values: ['OPEN', 'RESOLVED', 'NEEDS_DECISION'] },
  { entity: 'ScheduledChecks', element: 'status', values: ['ACTIVE', 'CANCELLED', 'ENDED'] },
  { entity: 'Signals', element: 'status', values: ['NEW', 'SEEN'] },
  { entity: 'TraceEvents', element: 'actorType', values: ['AGENT', 'HUMAN', 'SCHEDULE'] },
  {
    entity: 'TraceEvents',
    element: 'actionName',
    values: [
      'START_RUN',
      'COMPLETE_STEP',
      'POSTED',
      'CLEARED',
      'APPROVAL_REQUESTED',
      'APPROVED',
      'REJECTED',
      'REVERSED',
      'REOPENED',
      'PERMISSION_DENIED',
      'TOOL_CALL',
    ],
  },
  { entity: 'TraceEvents', element: 'outcome', values: ['SUCCEEDED', 'FAILED'] },
  {
    entity: 'Settings',
    element: 'code',
    values: [
      'AUTO_POST_LIMIT',
      'CUSTOMER_RULE',
      'MODE',
      'SCRIPTED',
      'SCENE',
      'PNL_ACCOUNT_RANGES',
      'DEFAULT_COMPANY_CODE',
      'DEFAULT_FISCAL_PERIOD',
    ],
  },
  { entity: 'Agents', element: 'code', values: ['CLOSING_ADVISOR', 'ACCRUALS', 'INTERCOMPANY', 'CASH_MATCHING', 'RECEIVABLES'] },
  {
    entity: 'ModelUsageStats',
    element: 'consumer',
    values: ['CLOSING_ADVISOR', 'ACCRUALS', 'INTERCOMPANY', 'CASH_MATCHING', 'RECEIVABLES', 'CONVERSATION'],
  },
];

const CODE_ELEMENTS = ['status', 'mode', 'role', 'intent', 'reasonCode', 'actorType', 'actionName', 'scenario', 'code', 'outcome'];

const AGENT_ASSOCIATIONS: [string, string][] = [
  ['PlanSteps', 'agent'],
  ['AgentActions', 'agent'],
  ['Proposals', 'agent'],
  ['Handoffs', 'fromAgent'],
  ['Handoffs', 'toAgent'],
];

const NAMED_AMOUNTS: [string, string][] = [
  ['closeworkspace.Proposals', 'amount'],
  ['closeworkspace.Proposals', 'effectOnResult'],
  ['closeworkspace.Proposals', 'referenceAverage'],
  ['closeworkspace.ProposalLines', 'debit'],
  ['closeworkspace.ProposalLines', 'credit'],
  ['sim.Receipts', 'amount'],
  ['sim.AccrualHistoryEntries', 'amount'],
  ['sim.OpenItems', 'amount'],
  ['sim.BankLines', 'amount'],
  ['sim.JournalEntries', 'debit'],
  ['sim.JournalEntries', 'credit'],
];

let csn: Csn;

beforeAll(async () => {
  csn = await loadModel();
});

function isToOneAssociationTo(entity: string, element: string, target: string): boolean {
  const el = elementsOf(csn, `${NS}.${entity}`)[element];
  const max = el?.cardinality?.max;
  return el?.type === 'cds.Association' && el.target === target && (max === undefined || max === 1);
}

describe('domain model (db/schema.cds)', () => {
  it('defines exactly the 15 domain entities in namespace closeworkspace (F-02 AC-3)', () => {
    expect(entityNames(csn, NS)).toEqual([...DOMAIN_ENTITIES].sort());
  });

  it('has Agents, ModelUsageStats and Settings instead of AgentRegistry, ModelUsage and Config (F-02 AC-3)', () => {
    expect(entityNames(csn, NS)).toEqual(expect.arrayContaining(['Agents', 'ModelUsageStats', 'Settings']));
    expect(csn.definitions[`${NS}.AgentRegistry`]).toBeUndefined();
    expect(csn.definitions[`${NS}.ModelUsage`]).toBeUndefined();
    expect(csn.definitions[`${NS}.Config`]).toBeUndefined();
  });

  it('names the renamed elements intent, isQuickDecision, isAnomaly, code and value (F-02 AC-5)', () => {
    expect(elementsOf(csn, `${NS}.Messages`)).toHaveProperty('intent');
    expect(elementsOf(csn, `${NS}.Messages`)).toHaveProperty('isQuickDecision');
    expect(elementsOf(csn, `${NS}.Proposals`)).toHaveProperty('isAnomaly');
    expect(elementsOf(csn, `${NS}.Settings`)).toHaveProperty('code');
    expect(elementsOf(csn, `${NS}.Settings`)).toHaveProperty('value');
  });

  it('has no element messageIntent, quickDecision, anomaly, configKey or configValue on any entity (F-02 AC-5)', () => {
    const old = ['messageIntent', 'quickDecision', 'anomaly', 'configKey', 'configValue'];
    const found = DOMAIN_ENTITIES.flatMap((entity) =>
      Object.keys(elementsOf(csn, `${NS}.${entity}`))
        .filter((element) => old.includes(element))
        .map((element) => `${entity}.${element}`),
    );
    expect(found).toEqual([]);
  });

  it('keys Agents by code, not by agent (F-02 AC-5)', () => {
    const keys = Object.entries(elementsOf(csn, `${NS}.Agents`))
      .filter(([, el]) => el.key === true)
      .map(([name]) => name);
    expect(keys).toEqual(['code']);
  });

  it.each(ENUMS)(
    'types $element of $entity with an enum from db/types.cds with exactly the listed values (F-02 AC-6)',
    ({ entity, element, values }) => {
      const typeName = elementsOf(csn, `${NS}.${entity}`)[element]?.type ?? '';
      const typeDef = csn.definitions[typeName];
      expect(typeDef?.kind).toBe('type');
      expect(locationFile(typeDef)).toMatch(/(^|\/)db\/types\.cds$/);
      const actual = Object.keys(typeDef?.enum ?? {});
      expect(actual).toHaveLength(values.length);
      expect([...actual].sort()).toEqual([...values].sort());
    },
  );

  it('types every status, mode, role, intent, reasonCode, actorType, actionName, scenario and code element with an enum type (F-02 AC-6, F-04 AC-2)', () => {
    const notEnum = DOMAIN_ENTITIES.flatMap((entity) =>
      Object.entries(elementsOf(csn, `${NS}.${entity}`))
        .filter(([name]) => CODE_ELEMENTS.includes(name))
        .filter(([, el]) => !csn.definitions[el.type ?? '']?.enum)
        .map(([name]) => `${entity}.${name}`),
    );
    expect(notEnum).toEqual([]);
  });

  it.each(AGENT_ASSOCIATIONS)('refers to agents from %s.%s by a to-one association to Agents (F-02 AC-6)', (entity, element) => {
    expect(isToOneAssociationTo(entity, element, `${NS}.Agents`)).toBe(true);
  });

  it('gives every decimal element of both namespaces precision 15 and scale 2 (F-02 AC-7)', () => {
    const decimals = Object.entries(csn.definitions)
      .filter(([name, def]) => def.kind === 'entity' && (name.startsWith(`${NS}.`) || name.startsWith('sim.')))
      .flatMap(([name, def]) =>
        Object.entries(def.elements ?? {})
          .filter(([, el]) => el.type === 'cds.Decimal')
          .map(([element, el]) => ({ element: `${name}.${element}`, ok: el.precision === 15 && el.scale === 2 })),
      );
    expect(decimals.length).toBeGreaterThanOrEqual(NAMED_AMOUNTS.length);
    expect(decimals.filter((decimal) => !decimal.ok).map((decimal) => decimal.element)).toEqual([]);
  });

  it.each(NAMED_AMOUNTS)('types the amount %s.%s as Decimal(15, 2) (F-02 AC-7)', (entity, element) => {
    const el = elementsOf(csn, entity)[element];
    expect(el).toMatchObject({ type: 'cds.Decimal', precision: 15, scale: 2 });
  });

  it('gives Proposals idempotencyKey, documentNumber, reasonCode and reasonText (F-02 AC-7, R5, R6)', () => {
    const elements = Object.keys(elementsOf(csn, `${NS}.Proposals`));
    expect(elements).toEqual(expect.arrayContaining(['idempotencyKey', 'documentNumber', 'reasonCode', 'reasonText']));
  });

  it('gives Runs the permission snapshot authSnapshot (F-02 AC-7, R9)', () => {
    expect(elementsOf(csn, `${NS}.Runs`)).toHaveProperty('authSnapshot');
  });

  it('links Signals.sourceCheck by a to-one association to ScheduledChecks (F-02 AC-7)', () => {
    expect(isToOneAssociationTo('Signals', 'sourceCheck', `${NS}.ScheduledChecks`)).toBe(true);
  });

  it('adds TOOL_CALL to TraceAction (F-05 AC-37)', () => {
    expect(Object.keys(csn.definitions[`${NS}.TraceAction`]?.enum ?? {})).toContain('TOOL_CALL');
  });

  it('types TraceEvents.outcome with the enum TraceOutcome of exactly SUCCEEDED and FAILED (F-05 AC-37)', () => {
    const outcome = elementsOf(csn, `${NS}.TraceEvents`).outcome;
    expect(outcome?.type).toBe(`${NS}.TraceOutcome`);
    expect(Object.keys(csn.definitions[`${NS}.TraceOutcome`]?.enum ?? {}).sort()).toEqual(['FAILED', 'SUCCEEDED']);
  });
});
