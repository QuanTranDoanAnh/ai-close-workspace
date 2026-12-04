import type { DecisionAction, Decider } from '../../srv/policy/decision-rules';
import { checkDecider, checkTransition } from '../../srv/policy/decision-rules';
import { renderText, seedRows } from '../fixtures/seed-files';

/** Technical users of the five seeded agents. */
const TECHNICAL_USERS = seedRows('closeworkspace-Agents.csv').map((row) => row.technicalUser ?? '');

/** The demo controller: role Controller, company codes 1010 and 1710 (open question 10). */
const CONTROLLER: Decider = { id: 'controller', isController: true, companyCodes: ['1010', '1710'] };

describe('checkDecider', () => {
  it('accepts the demo controller for a proposal in 1010 (F-04 AC-20, R3)', () => {
    expect(checkDecider({ decider: CONTROLLER, proposalCompanyCodes: ['1010'], technicalUsers: TECHNICAL_USERS })).toEqual({ ok: true });
  });

  it('accepts the demo controller for a proposal touching 1010 and 1710 (F-04 AC-20, R3)', () => {
    expect(checkDecider({ decider: CONTROLLER, proposalCompanyCodes: ['1010', '1710'], technicalUsers: TECHNICAL_USERS })).toEqual({
      ok: true,
    });
  });

  it.each([['AGENT_ACCR_01'], ['AGENT_ICO_01']])(
    'refuses the technical user %s with 403 even with role Controller (F-04 AC-18, R3)',
    (id) => {
      const result = checkDecider({
        decider: { id, isController: true, companyCodes: ['1010', '1710'] },
        proposalCompanyCodes: ['1010'],
        technicalUsers: TECHNICAL_USERS,
      });
      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.status).toBe(403);
      expect(result.text.key).toBe('proposal.deciderNotHuman');
    },
  );

  it('names R3 in the refusal of a technical user (F-04 AC-18, R3)', () => {
    const result = checkDecider({
      decider: { id: 'AGENT_ACCR_01', isController: true, companyCodes: ['1010'] },
      proposalCompanyCodes: ['1010'],
      technicalUsers: TECHNICAL_USERS,
    });
    if (result.ok) {
      throw new Error('expected a refusal');
    }
    expect(renderText(result.text)).toContain('R3');
  });

  it('refuses a human without role Controller with 403 (F-04 AC-18, R3)', () => {
    const result = checkDecider({
      decider: { id: 'viewer', isController: false, companyCodes: ['1010', '1710'] },
      proposalCompanyCodes: ['1010'],
      technicalUsers: TECHNICAL_USERS,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.status).toBe(403);
  });

  it('refuses a controller holding only 1010 for a proposal touching 1010 and 1710 with 403 (F-04 AC-18, R3)', () => {
    const result = checkDecider({
      decider: { id: 'controller', isController: true, companyCodes: ['1010'] },
      proposalCompanyCodes: ['1010', '1710'],
      technicalUsers: TECHNICAL_USERS,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.status).toBe(403);
    expect(result.text.key).toBe('proposal.deciderLacksCompanyCode');
  });
});

describe('checkTransition', () => {
  const allowed: [DecisionAction, string][] = [
    ['approve', 'PENDING'],
    ['approve', 'APPROVED'],
    ['reject', 'PENDING'],
    ['reverse', 'POSTED'],
    ['reopen', 'REJECTED'],
  ];

  it.each(allowed)('allows %s on %s (F-04 AC-25)', (action, status) => {
    const result = checkTransition({ action, status, reasonCode: 'OVER_LIMIT' });
    expect(result).toEqual({ ok: true });
  });

  it('treats approve on POSTED as a no-op that returns the proposal unchanged (F-04 AC-21, R6)', () => {
    expect(checkTransition({ action: 'approve', status: 'POSTED', reasonCode: 'OVER_LIMIT' })).toEqual({ ok: true, noOp: true });
  });

  const refused: [DecisionAction, string][] = [
    ['approve', 'REJECTED'],
    ['reject', 'POSTED'],
    ['reject', 'REJECTED'],
    ['reverse', 'PENDING'],
    ['reverse', 'REJECTED'],
    ['reopen', 'PENDING'],
    ['reopen', 'POSTED'],
  ];

  it.each(refused)('refuses %s on %s with 409 (F-04 AC-25)', (action, status) => {
    const result = checkTransition({ action, status, reasonCode: 'OVER_LIMIT' });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.status).toBe(409);
    expect(result.text.key).toBe('proposal.transitionRefused');
  });

  it('refuses approve of a pending NO_UNIQUE_MATCH proposal with 409 (F-04 AC-25, R10)', () => {
    const result = checkTransition({ action: 'approve', status: 'PENDING', reasonCode: 'NO_UNIQUE_MATCH' });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.status).toBe(409);
    expect(result.text.key).toBe('proposal.noUniqueMatchNotApprovable');
  });
});
