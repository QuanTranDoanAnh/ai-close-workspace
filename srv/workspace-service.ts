import cds from '@sap/cds';
import type { Decider } from './policy/decision-rules';
import type { Proposal } from './orchestrator/proposal-lifecycle';
import { approveProposal, rejectProposal, reopenProposal, reverseProposal } from './orchestrator/proposal-lifecycle';
import { RequestError } from './orchestrator/request-error';

type Decision = (proposalId: string, decider: Decider, now: string) => Promise<Proposal>;

const DECISIONS: Record<string, Decision> = {
  approve: approveProposal,
  reject: rejectProposal,
  reverse: reverseProposal,
  reopen: reopenProposal,
};

/** The deciding user as the lifecycle sees it: ID, role Controller, company codes (R3; open question 10). */
function deciderOf(user: cds.User): Decider {
  const codes: unknown = user.attr.companyCode;
  const companyCodes = Array.isArray(codes) ? codes.map(String) : typeof codes === 'string' ? [codes] : [];
  return { id: user.id, isController: user.is('Controller'), companyCodes };
}

export default class WorkspaceService extends cds.ApplicationService {
  override init(): Promise<void> {
    for (const [action, decision] of Object.entries(DECISIONS)) {
      this.on(action, async (req) => {
        const { proposalID } = req.data as { proposalID?: string };
        try {
          return await decision(String(proposalID ?? ''), deciderOf(req.user), new Date().toISOString());
        } catch (error) {
          if (error instanceof RequestError) {
            return req.reject(error.status, error.message);
          }
          throw error;
        }
      });
    }
    return super.init();
  }
}
