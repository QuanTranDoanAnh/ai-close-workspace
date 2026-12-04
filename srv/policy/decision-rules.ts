/**
 * Decision rules (R3, architecture 7.4 as amended): who may decide on a proposal, and which status
 * transitions the four decision actions allow.
 */
import type { TextRef } from './permission-check';

export type DecisionAction = 'approve' | 'reject' | 'reverse' | 'reopen';

/** The user deciding: ID, whether the user holds role Controller, and the user's company codes. */
export interface Decider {
  id: string;
  isController: boolean;
  companyCodes: string[];
}

export type DecisionCheck = { ok: true } | { ok: false; status: 403 | 409; text: TextRef };

/** The status from which each action is allowed. */
const ALLOWED_FROM: Record<DecisionAction, string> = {
  approve: 'PENDING',
  reject: 'PENDING',
  reverse: 'POSTED',
  reopen: 'REJECTED',
};

/** Only a human with role Controller holding every company code of the proposal decides (R3). */
export function checkDecider(input: { decider: Decider; proposalCompanyCodes: string[]; technicalUsers: string[] }): DecisionCheck {
  const { decider, proposalCompanyCodes, technicalUsers } = input;
  if (technicalUsers.includes(decider.id) || !decider.isController) {
    return { ok: false, status: 403, text: { key: 'proposal.deciderNotHuman', args: [decider.id] } };
  }
  const missing = proposalCompanyCodes.filter((code) => !decider.companyCodes.includes(code));
  if (missing.length > 0) {
    return { ok: false, status: 403, text: { key: 'proposal.deciderLacksCompanyCode', args: [decider.id, missing.join(', ')] } };
  }
  return { ok: true };
}

/**
 * Checks an action against the proposal status. Approve also accepts APPROVED (retry after a failed
 * posting) and treats POSTED as a no-op (R6); a NO_UNIQUE_MATCH proposal is never approvable.
 */
export function checkTransition(input: {
  action: DecisionAction;
  status: string;
  reasonCode: string;
}): DecisionCheck | { ok: true; noOp: true } {
  const { action, status, reasonCode } = input;
  if (action === 'approve') {
    if (status === 'POSTED') {
      return { ok: true, noOp: true };
    }
    if ((status === 'PENDING' || status === 'APPROVED') && reasonCode === 'NO_UNIQUE_MATCH') {
      return { ok: false, status: 409, text: { key: 'proposal.noUniqueMatchNotApprovable', args: [] } };
    }
    if (status === 'APPROVED') {
      return { ok: true };
    }
  }
  if (status === ALLOWED_FROM[action]) {
    return { ok: true };
  }
  return { ok: false, status: 409, text: { key: 'proposal.transitionRefused', args: [action, status] } };
}
