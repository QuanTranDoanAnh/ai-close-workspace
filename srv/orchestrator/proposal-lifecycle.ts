/**
 * Proposal lifecycle (architecture 7.4 as amended by F-04 open questions 3, 4 and 13; R3, R6, R7).
 * Every status change is a conditional update; only its winner writes trace events and key figures.
 * Approval commits APPROVED before the ledger call, so a failed posting leaves it APPROVED for a retry with the same key.
 */
import cds from '@sap/cds';
import { bindPorts } from '../adapters/index';
import type { PortMode } from '../adapters/index';
import type { KeyFigureEvent } from '../impact/key-figures';
import { formatAmount, toCents } from '../policy/amounts';
import type { Decider, DecisionAction } from '../policy/decision-rules';
import { checkDecider, checkTransition } from '../policy/decision-rules';
import type { TextRef } from '../policy/permission-check';
import type { Row } from './records';
import { amountText, inTransaction, readAgent, readProposal, readRun, readTechnicalUsers } from './records';
import { applyKeyFigureEvent } from './run-figures';
import { refreshRunStatus } from './run-state';
import { requestError } from './texts';
import type { TraceAction } from './trace-writer';
import { writeTraceEvent } from './trace-writer';

const LOG = cds.log('orchestrator');
const PROPOSALS = 'closeworkspace.Proposals';

/** A stored proposal row of closeworkspace.Proposals. */
export type Proposal = Row;

/** Everything a decision needs, read in one transaction. */
interface DecisionContext {
  proposal: Proposal;
  run: Row;
  lines: Row[];
  noOp: boolean;
}

/** One status change: the conditional update and what its winner records. */
interface StatusChange {
  action: DecisionAction;
  from: string;
  set: Row;
  event?: { actor: string; actorType: 'AGENT' | 'HUMAN'; actionName: TraceAction; text: TextRef; reference?: string };
  figure: KeyFigureEvent;
}

async function readLines(proposalId: string): Promise<Row[]> {
  const rows: unknown = await cds.run(
    cds.ql.SELECT.from('closeworkspace.ProposalLines').where({ proposal_ID: proposalId }).orderBy('glAccount'),
  );
  return Array.isArray(rows) ? (rows as Row[]) : [];
}

/** The company codes a proposal touches: those of its lines and their partners, else the run's (open question 10). */
function companyCodesOf(run: Row, lines: Row[]): string[] {
  const codes = new Set<string>();
  for (const line of lines) {
    for (const code of [line.companyCode, line.partnerCompanyCode]) {
      if (typeof code === 'string' && code !== '') {
        codes.add(code);
      }
    }
  }
  if (codes.size === 0) {
    codes.add(String(run.companyCode));
  }
  return [...codes].sort();
}

/** Reads the proposal and checks decider (R3) and transition; refuses with 404, 403 or 409 before anything changes. */
async function prepare(proposalId: string, decider: Decider, action: DecisionAction): Promise<DecisionContext> {
  return inTransaction(async () => {
    const proposal = await readProposal(proposalId);
    if (!proposal) {
      throw requestError(404, { key: 'proposal.notFound', args: [proposalId] });
    }
    const run = await readRun(String(proposal.run_ID));
    const lines = await readLines(proposalId);
    const deciderCheck = checkDecider({
      decider,
      proposalCompanyCodes: companyCodesOf(run, lines),
      technicalUsers: await readTechnicalUsers(),
    });
    if (!deciderCheck.ok) {
      throw requestError(deciderCheck.status, deciderCheck.text);
    }
    const transition = checkTransition({ action, status: String(proposal.status), reasonCode: String(proposal.reasonCode ?? '') });
    if (!transition.ok) {
      throw requestError(transition.status, transition.text);
    }
    return { proposal, run, lines, noOp: 'noOp' in transition };
  });
}

/** Applies a status change in its own transaction; returns false when another call changed the status first. */
async function change(proposal: Proposal, now: string, update: StatusChange): Promise<boolean> {
  const runId = String(proposal.run_ID);
  return inTransaction(async () => {
    const affected: unknown = await cds.run(
      cds.ql.UPDATE.entity(PROPOSALS).set(update.set).where({ ID: proposal.ID, status: update.from }),
    );
    if (Number(affected) !== 1) {
      return false;
    }
    if (update.event) {
      await writeTraceEvent({ runId, occurredAt: now, ...update.event });
    }
    await applyKeyFigureEvent(runId, update.figure);
    await refreshRunStatus(runId);
    return true;
  });
}

async function current(proposalId: string): Promise<Proposal> {
  const proposal = await inTransaction(() => readProposal(proposalId));
  if (!proposal) {
    throw requestError(404, { key: 'proposal.notFound', args: [proposalId] });
  }
  return proposal;
}

function titleOf(proposal: Proposal): string {
  return String(proposal.title ?? '');
}

/** Posts the approved proposal under the agent's technical user with the proposal's key (R3, R6). */
async function post(context: DecisionContext): Promise<{ documentNumber: string; technicalUser: string }> {
  const { proposal, run, lines } = context;
  const agent = await inTransaction(() => readAgent(String(proposal.agent_code)));
  try {
    const documentNumber = await bindPorts(String(run.mode) as PortMode).ledger.postJournalEntry({
      companyCode: String(lines[0]?.companyCode ?? run.companyCode),
      fiscalPeriod: String(run.fiscalPeriod),
      postingDate: String(proposal.postingDate),
      reference: String(proposal.reference ?? ''),
      currency: String(proposal.currency),
      postedBy: agent.technicalUser,
      idempotencyKey: String(proposal.idempotencyKey ?? ''),
      lines: lines.map((line) => ({ glAccount: String(line.glAccount), debit: amountText(line.debit), credit: amountText(line.credit) })),
    });
    return { documentNumber, technicalUser: agent.technicalUser };
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    LOG.warn('posting an approved proposal failed:', cause);
    throw requestError(502, { key: 'posting.portFailed', args: [cause] }, error);
  }
}

/** Approves a proposal: PENDING to APPROVED (committed), then the posting, then APPROVED to POSTED (R3, R6, R7). */
export async function approveProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal> {
  const context = await prepare(proposalId, decider, 'approve');
  const { proposal } = context;
  if (context.noOp) {
    return proposal;
  }
  if (proposal.status === 'PENDING') {
    await change(proposal, now, {
      action: 'approve',
      from: 'PENDING',
      set: { status: 'APPROVED', decidedBy: decider.id, decidedAt: now },
      event: { actor: decider.id, actorType: 'HUMAN', actionName: 'APPROVED', text: { key: 'trace.approved', args: [titleOf(proposal)] } },
      figure: 'STATE_CHANGED',
    });
  }
  const { documentNumber, technicalUser } = await post(context);
  await change(proposal, now, {
    action: 'approve',
    from: 'APPROVED',
    set: { status: 'POSTED', documentNumber },
    event: {
      actor: technicalUser,
      actorType: 'AGENT',
      actionName: 'POSTED',
      text: {
        key: 'trace.posted',
        args: [documentNumber, formatAmount(toCents(amountText(proposal.amount))), String(context.lines[0]?.companyCode ?? '')],
      },
      reference: documentNumber,
    },
    figure: 'APPROVED_POSTED',
  });
  return current(proposalId);
}

/** Rejects a pending proposal (INT-04). */
export async function rejectProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal> {
  const { proposal } = await prepare(proposalId, decider, 'reject');
  await decide(proposal, now, {
    action: 'reject',
    from: 'PENDING',
    set: { status: 'REJECTED', decidedBy: decider.id, decidedAt: now },
    event: { actor: decider.id, actorType: 'HUMAN', actionName: 'REJECTED', text: { key: 'trace.rejected', args: [titleOf(proposal)] } },
    figure: 'STATE_CHANGED',
  });
  return current(proposalId);
}

/**
 * Reverses a posted proposal in simulated mode (open question 3 (a)): back to PENDING without document number,
 * with a new key derived from the reversed document, so that a later approval posts a new document (R6).
 */
export async function reverseProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal> {
  const { proposal } = await prepare(proposalId, decider, 'reverse');
  const reversed = String(proposal.documentNumber ?? '');
  await decide(proposal, now, {
    action: 'reverse',
    from: 'POSTED',
    set: { status: 'PENDING', documentNumber: null, decidedBy: null, decidedAt: null, idempotencyKey: `${proposalId}:after:${reversed}` },
    event: {
      actor: decider.id,
      actorType: 'HUMAN',
      actionName: 'REVERSED',
      text: { key: 'trace.reversed', args: [titleOf(proposal), reversed] },
      reference: reversed,
    },
    figure: 'REVERSED',
  });
  return current(proposalId);
}

/** Reopens a rejected proposal (architecture 7.4). */
export async function reopenProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal> {
  const { proposal } = await prepare(proposalId, decider, 'reopen');
  await decide(proposal, now, {
    action: 'reopen',
    from: 'REJECTED',
    set: { status: 'PENDING' },
    event: { actor: decider.id, actorType: 'HUMAN', actionName: 'REOPENED', text: { key: 'trace.reopened', args: [titleOf(proposal)] } },
    figure: 'STATE_CHANGED',
  });
  return current(proposalId);
}

/** A human decision that lost a race to another call is refused like any other transition from the new status. */
async function decide(proposal: Proposal, now: string, update: StatusChange): Promise<void> {
  if (!(await change(proposal, now, update))) {
    const latest = await current(String(proposal.ID));
    throw requestError(409, { key: 'proposal.transitionRefused', args: [update.action, String(latest.status)] });
  }
}
