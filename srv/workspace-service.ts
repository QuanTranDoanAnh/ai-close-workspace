import cds from '@sap/cds';
import { handleMessage } from './conversation/conversation-handler';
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

/** The company codes of the user's role attribute (R9). */
function companyCodesOf(user: cds.User): string[] {
  const codes: unknown = user.attr.companyCode;
  return Array.isArray(codes) ? codes.map(String) : typeof codes === 'string' ? [codes] : [];
}

/** The deciding user as the lifecycle sees it: ID, role Controller, company codes (R3; open question 10). */
function deciderOf(user: cds.User): Decider {
  return { id: user.id, isController: user.is('Controller'), companyCodes: companyCodesOf(user) };
}

/** Runs the work and turns a RequestError into a rejection with its status and text (SRV-14). */
async function rejecting<T>(req: cds.Request, work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RequestError) {
      return req.reject(error.status, error.message);
    }
    throw error;
  }
}

export default class WorkspaceService extends cds.ApplicationService {
  override init(): Promise<void> {
    for (const [action, decision] of Object.entries(DECISIONS)) {
      this.on(action, (req) => {
        const { proposalID } = req.data as { proposalID?: string };
        return rejecting(req, () => decision(String(proposalID ?? ''), deciderOf(req.user), new Date().toISOString()));
      });
    }
    // INT-01: a typed message; with no run selected it may start a run (architecture 9)
    this.on('sendMessage', (req) => {
      const { runID, text } = req.data as { runID?: string | null; text?: unknown };
      return rejecting(req, () => handleMessage({ runId: runID, text, user: { id: req.user.id, companyCodes: companyCodesOf(req.user) } }));
    });
    return super.init();
  }
}
