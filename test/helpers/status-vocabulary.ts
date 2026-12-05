/**
 * The status vocabulary of intent-spec 9.2 with the amendment of F-06 decision 1, and the status mapping of
 * docs/work/F-06/spec.md, as expected values for the shared status formatter (F-06 AC-28) and the service
 * criticality (F-06 AC-30). Plain data: it imports neither the app nor CAP, so the service tests do not depend
 * on the UI module and the formatter tests do not depend on the service.
 */

/** The status kinds of the F-06 mapping table. */
export type VocabularyKind = 'RUN' | 'PLAN_STEP' | 'AGENT_ACTION' | 'PROPOSAL' | 'HANDOFF';

/** The sap.ui.core.ValueState values the formatter may return. */
export type VocabularyState = 'None' | 'Information' | 'Warning' | 'Success' | 'Error';

/** One entry of the vocabulary: i18n key, English text of 9.2, semantic state, SAP icon ('' = none). */
export interface VocabularyEntry {
  key: string;
  text: string;
  state: VocabularyState;
  icon: string;
}

/** The vocabulary table of plan.md, "Shared status formatter". */
export const VOCABULARY: Record<string, VocabularyEntry> = {
  notStarted: { key: 'status.notStarted', text: 'Not started', state: 'None', icon: '' },
  inProgress: { key: 'status.inProgress', text: 'In progress', state: 'Information', icon: 'sap-icon://information' },
  needsDecision: { key: 'status.needsDecision', text: 'Needs your decision', state: 'Warning', icon: 'sap-icon://alert' },
  handedOver: { key: 'status.handedOver', text: 'Handed over', state: 'Information', icon: 'sap-icon://information' },
  done: { key: 'status.done', text: 'Done', state: 'Success', icon: 'sap-icon://sys-enter-2' },
  rejectedReturned: { key: 'status.rejectedReturned', text: 'Rejected, returned to agent', state: 'Error', icon: 'sap-icon://error' },
  readyToRun: { key: 'status.readyToRun', text: 'Ready to run', state: 'Information', icon: 'sap-icon://information' },
  failed: { key: 'status.failed', text: 'Failed', state: 'Error', icon: 'sap-icon://error' },
  approvedAndPosted: { key: 'status.approvedAndPosted', text: 'Approved and posted', state: 'Success', icon: 'sap-icon://sys-enter-2' },
  reversed: { key: 'status.reversed', text: 'Reversed', state: 'None', icon: '' },
};

function entry(name: string): VocabularyEntry {
  const found = VOCABULARY[name];
  if (!found) {
    throw new Error(`No vocabulary entry ${name}`);
  }
  return found;
}

/** One row of the status mapping table of the F-06 spec. */
export interface StatusMappingRow {
  kind: VocabularyKind;
  code: string;
  entry: VocabularyEntry;
}

/** The status mapping table of the F-06 spec: 5 run, 8 plan-step, 3 agent-action, 5 proposal and 3 handoff codes. */
export const STATUS_MAPPING: StatusMappingRow[] = [
  { kind: 'RUN', code: 'PLANNING', entry: entry('inProgress') },
  { kind: 'RUN', code: 'RUNNING', entry: entry('inProgress') },
  { kind: 'RUN', code: 'WAITING_FOR_DECISION', entry: entry('needsDecision') },
  { kind: 'RUN', code: 'COMPLETED', entry: entry('done') },
  { kind: 'RUN', code: 'FAILED', entry: entry('failed') },
  { kind: 'PLAN_STEP', code: 'NOT_STARTED', entry: entry('notStarted') },
  { kind: 'PLAN_STEP', code: 'IN_PROGRESS', entry: entry('inProgress') },
  { kind: 'PLAN_STEP', code: 'NEEDS_DECISION', entry: entry('needsDecision') },
  { kind: 'PLAN_STEP', code: 'HANDED_OVER', entry: entry('handedOver') },
  { kind: 'PLAN_STEP', code: 'DONE', entry: entry('done') },
  { kind: 'PLAN_STEP', code: 'REJECTED_RETURNED', entry: entry('rejectedReturned') },
  { kind: 'PLAN_STEP', code: 'READY', entry: entry('readyToRun') },
  { kind: 'PLAN_STEP', code: 'FAILED', entry: entry('failed') },
  { kind: 'AGENT_ACTION', code: 'IN_PROGRESS', entry: entry('inProgress') },
  { kind: 'AGENT_ACTION', code: 'DONE', entry: entry('done') },
  { kind: 'AGENT_ACTION', code: 'FAILED', entry: entry('failed') },
  { kind: 'PROPOSAL', code: 'PENDING', entry: entry('needsDecision') },
  { kind: 'PROPOSAL', code: 'APPROVED', entry: entry('inProgress') },
  { kind: 'PROPOSAL', code: 'POSTED', entry: entry('approvedAndPosted') },
  { kind: 'PROPOSAL', code: 'REJECTED', entry: entry('rejectedReturned') },
  { kind: 'PROPOSAL', code: 'REVERSED', entry: entry('reversed') },
  { kind: 'HANDOFF', code: 'OPEN', entry: entry('handedOver') },
  { kind: 'HANDOFF', code: 'RESOLVED', entry: entry('done') },
  { kind: 'HANDOFF', code: 'NEEDS_DECISION', entry: entry('needsDecision') },
];

/** The entity of WorkspaceService and of the database for each kind. */
export const ENTITY_OF_KIND: Record<VocabularyKind, string> = {
  RUN: 'Runs',
  PLAN_STEP: 'PlanSteps',
  AGENT_ACTION: 'AgentActions',
  PROPOSAL: 'Proposals',
  HANDOFF: 'Handoffs',
};

/** Semantic state to criticality, by the values of the OData UI vocabulary CriticalityType (F-06 decision 2). */
const CRITICALITY_OF_STATE: Record<VocabularyState, number> = {
  None: 0,
  Error: 1,
  Warning: 2,
  Success: 3,
  Information: 5,
};

/** The criticality the service must deliver for a formatter state. */
export function stateToCriticality(state: string): number {
  if (!(state in CRITICALITY_OF_STATE)) {
    throw new Error(`Not a semantic state: ${state}`);
  }
  return CRITICALITY_OF_STATE[state as VocabularyState];
}
