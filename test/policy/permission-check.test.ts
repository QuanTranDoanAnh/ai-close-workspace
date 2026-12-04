import type { AgentAction, AgentGrant } from '../../srv/policy/permission-check';
import { checkPermission, parsePermissionSnapshot, snapshotForController } from '../../srv/policy/permission-check';
import { renderText, seedRows } from '../fixtures/seed-files';

/** The five seeded agents, as the Agents rows give them. */
const AGENTS: Map<string, AgentGrant> = new Map(
  seedRows('closeworkspace-Agents.csv').map((row) => [
    row.code ?? '',
    {
      code: row.code ?? '',
      technicalUser: row.technicalUser ?? '',
      allowedActions: row.allowedActions ?? '',
      companyCodes: row.companyCodes ?? '',
    },
  ]),
);

const ALL_ACTIONS: AgentAction[] = [
  'READ_CLOSING_TASKS',
  'READ_RECEIPTS',
  'POST_JOURNAL_ENTRY',
  'READ_OPEN_ITEMS',
  'READ_BANK_LINES',
  'CREATE_HANDOFF',
  'CLEAR_OPEN_ITEM',
];

/** The default snapshot of the test run: the demo controller with 1010 and 1710 and all actions (open question 10). */
const DEFAULT_SNAPSHOT = snapshotForController('controller', ['1010', '1710']);

function agent(code: string): AgentGrant {
  const grant = AGENTS.get(code);
  if (!grant) {
    throw new Error(`Agent ${code} is not seeded`);
  }
  return grant;
}

describe('snapshotForController', () => {
  it('builds a snapshot with the user, the company codes and all seven actions (F-04 AC-14, R9)', () => {
    const snapshot = parsePermissionSnapshot(DEFAULT_SNAPSHOT);
    expect(snapshot?.user).toBe('controller');
    expect([...(snapshot?.companyCodes ?? [])].sort()).toEqual(['1010', '1710']);
    expect([...(snapshot?.actions ?? [])].sort()).toEqual([...ALL_ACTIONS].sort());
  });
});

describe('parsePermissionSnapshot', () => {
  it.each([[''], [null], [undefined], ['{'], ['{"user":"x"}']])(
    'returns nothing for the empty or unreadable snapshot %p (F-04 AC-15, R9)',
    (text) => {
      expect(parsePermissionSnapshot(text)).toBeUndefined();
    },
  );
});

describe('checkPermission', () => {
  it('allows the accruals agent to post in 1010 (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('ACCRUALS'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1010'],
      snapshot: DEFAULT_SNAPSHOT,
    });
    expect(result).toEqual({ allowed: true });
  });

  it('denies the accruals agent posting in 1710 on the agent side, naming R9 (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('ACCRUALS'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1710'],
      snapshot: DEFAULT_SNAPSHOT,
    });
    expect(result.allowed).toBe(false);
    if (result.allowed) {
      return;
    }
    expect(result.side).toBe('AGENT');
    expect(result.text.key).toBe('permission.deniedAgent');
    expect(renderText(result.text)).toContain('R9');
  });

  it('denies the closing advisor posting in 1010 on the agent side, because it lacks the action (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('CLOSING_ADVISOR'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1010'],
      snapshot: DEFAULT_SNAPSHOT,
    });
    expect(result.allowed).toBe(false);
    if (result.allowed) {
      return;
    }
    expect(result.side).toBe('AGENT');
    expect(result.text.key).toBe('permission.deniedAgent');
    expect(renderText(result.text)).toContain('R9');
  });

  it('allows the receivables agent to clear an open item in 1010 (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('RECEIVABLES'),
      action: 'CLEAR_OPEN_ITEM',
      companyCodes: ['1010'],
      snapshot: DEFAULT_SNAPSHOT,
    });
    expect(result).toEqual({ allowed: true });
  });

  it('denies the intercompany agent posting in 1710 on the user side when the snapshot allows only 1010 (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('INTERCOMPANY'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1710'],
      snapshot: snapshotForController('controller', ['1010']),
    });
    expect(result.allowed).toBe(false);
    if (result.allowed) {
      return;
    }
    expect(result.side).toBe('USER');
    expect(result.text.key).toBe('permission.deniedUser');
    expect(renderText(result.text)).toContain('R9');
  });

  it('allows the intercompany agent a posting touching 1010 and 1710 when both sides hold both codes (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('INTERCOMPANY'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1010', '1710'],
      snapshot: DEFAULT_SNAPSHOT,
    });
    expect(result).toEqual({ allowed: true });
  });

  it('denies a posting touching 1010 and 1710 when the user holds only one of them (F-04 AC-14, R9)', () => {
    const result = checkPermission({
      agent: agent('INTERCOMPANY'),
      action: 'POST_JOURNAL_ENTRY',
      companyCodes: ['1010', '1710'],
      snapshot: snapshotForController('controller', ['1010']),
    });
    expect(result.allowed).toBe(false);
    if (result.allowed) {
      return;
    }
    expect(result.side).toBe('USER');
  });

  it('denies an action that the snapshot does not list, on the user side (F-04 AC-14, R9)', () => {
    const snapshot = JSON.stringify({ user: 'controller', companyCodes: ['1010', '1710'], actions: ['READ_RECEIPTS'] });
    const result = checkPermission({ agent: agent('ACCRUALS'), action: 'POST_JOURNAL_ENTRY', companyCodes: ['1010'], snapshot });
    expect(result.allowed).toBe(false);
    if (result.allowed) {
      return;
    }
    expect(result.side).toBe('USER');
    expect(result.text.key).toBe('permission.deniedUser');
  });

  it.each([[''], [null], [undefined], ['{'], ['{"user":"x"}']])(
    'denies every agent and every action on the user side for the snapshot %p (F-04 AC-15, R9)',
    (snapshot) => {
      const results = [...AGENTS.values()].flatMap((grant) =>
        ALL_ACTIONS.map((action) => checkPermission({ agent: grant, action, companyCodes: ['1010'], snapshot })),
      );
      expect(results).toHaveLength(AGENTS.size * ALL_ACTIONS.length);
      for (const result of results) {
        expect(result).toEqual({ allowed: false, side: 'USER', text: expect.objectContaining({ key: 'permission.snapshotMissing' }) });
      }
    },
  );

  it('gives the same answer when asked twice with the same inputs (F-04 AC-4, R9)', () => {
    const input = { agent: agent('ACCRUALS'), action: 'POST_JOURNAL_ENTRY' as const, companyCodes: ['1710'], snapshot: DEFAULT_SNAPSHOT };
    expect(checkPermission(input)).toStrictEqual(checkPermission(input));
  });
});
