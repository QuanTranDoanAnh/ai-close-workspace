/**
 * Permission intersection (R9): an agent acts only within its own grants and those of the user who
 * started the run, as recorded in the run's permission snapshot.
 */

/** The allowedActions values of the Agents seed. */
export type AgentAction =
  | 'READ_CLOSING_TASKS'
  | 'READ_RECEIPTS'
  | 'POST_JOURNAL_ENTRY'
  | 'READ_OPEN_ITEMS'
  | 'READ_BANK_LINES'
  | 'CREATE_HANDOFF'
  | 'CLEAR_OPEN_ITEM';

const AGENT_ACTIONS: readonly AgentAction[] = [
  'READ_CLOSING_TASKS',
  'READ_RECEIPTS',
  'POST_JOURNAL_ENTRY',
  'READ_OPEN_ITEMS',
  'READ_BANK_LINES',
  'CREATE_HANDOFF',
  'CLEAR_OPEN_ITEM',
];

/** What the user who started the run may do (Runs.authSnapshot, as JSON). */
export interface PermissionSnapshot {
  user: string;
  companyCodes: string[];
  actions: AgentAction[];
}

/** One Agents row; allowedActions and companyCodes are comma-separated as stored. */
export interface AgentGrant {
  code: string;
  technicalUser: string;
  allowedActions: string;
  companyCodes: string;
}

/** An i18n key of srv/_i18n/i18n.properties with its placeholder values. */
export interface TextRef {
  key: string;
  args: string[];
}

export type PermissionResult = { allowed: true } | { allowed: false; side: 'AGENT' | 'USER'; text: TextRef };

function isAgentAction(value: unknown): value is AgentAction {
  return typeof value === 'string' && (AGENT_ACTIONS as readonly string[]).includes(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/** The snapshot of a controller with all seven actions, as JSON (used when a run starts). */
export function snapshotForController(user: string, companyCodes: string[]): string {
  const snapshot: PermissionSnapshot = { user, companyCodes: [...companyCodes], actions: [...AGENT_ACTIONS] };
  return JSON.stringify(snapshot);
}

/** Reads a stored snapshot. Empty, unreadable or incomplete text gives undefined. */
export function parsePermissionSnapshot(text: string | null | undefined): PermissionSnapshot | undefined {
  if (typeof text !== 'string' || text.trim() === '') {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  const { user, companyCodes, actions } = parsed as Record<string, unknown>;
  if (typeof user !== 'string' || user === '' || !isStringArray(companyCodes) || !Array.isArray(actions)) {
    return undefined;
  }
  return { user, companyCodes: [...companyCodes], actions: actions.filter(isAgentAction) };
}

/** Allowed only if the action and every company code are granted to the agent and in the snapshot. */
export function checkPermission(input: {
  agent: AgentGrant;
  action: AgentAction;
  companyCodes: string[];
  snapshot: string | null | undefined;
}): PermissionResult {
  const { agent, action, companyCodes } = input;
  const snapshot = parsePermissionSnapshot(input.snapshot);
  if (!snapshot) {
    return { allowed: false, side: 'USER', text: { key: 'permission.snapshotMissing', args: [] } };
  }
  const agentActions = splitList(agent.allowedActions);
  const agentCodes = splitList(agent.companyCodes);
  const agentMissing = companyCodes.filter((code) => !agentCodes.includes(code));
  if (!agentActions.includes(action) || agentMissing.length > 0) {
    const codes = agentMissing.length > 0 ? agentMissing : companyCodes;
    return { allowed: false, side: 'AGENT', text: { key: 'permission.deniedAgent', args: [agent.code, action, codes.join(', ')] } };
  }
  const userMissing = companyCodes.filter((code) => !snapshot.companyCodes.includes(code));
  if (!snapshot.actions.includes(action) || userMissing.length > 0) {
    const codes = userMissing.length > 0 ? userMissing : companyCodes;
    return { allowed: false, side: 'USER', text: { key: 'permission.deniedUser', args: [snapshot.user, action, codes.join(', ')] } };
  }
  return { allowed: true };
}
