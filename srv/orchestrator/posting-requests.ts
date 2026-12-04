/**
 * The posting and clearing requests of the agents (architecture 5.2, 7.6): permission check (R9), decision
 * (R1, R2, R10, R5), impact (R13), then the ledger port under the agent's technical user, or a PENDING proposal.
 * A repeated request returns the stored result and records nothing (R6). A failed port call records nothing (R7).
 */
import cds from '@sap/cds';
import { bindPorts } from '../adapters/index';
import type { PortMode } from '../adapters/index';
import { anomaly, blockersDelta, effectOnResult, parseAccountRanges } from '../impact/impact-calculator';
import type { LedgerPort } from '../ports/ledger.port';
import { formatAmount, fromCents, toCents } from '../policy/amounts';
import type { BankLineInput } from '../policy/clearing-rules';
import { decideClearing } from '../policy/clearing-rules';
import type { AgentAction, AgentGrant, TextRef } from '../policy/permission-check';
import { checkPermission } from '../policy/permission-check';
import type { PostingLine } from '../policy/posting-rules';
import { affectedCompanyCodes, decidePosting, parseAutoPostLimit } from '../policy/posting-rules';
import type { Row } from './records';
import { findHeldProposal, inTransaction, readAgent, readRun, readSetting } from './records';
import { applyKeyFigureEvent } from './run-figures';
import { renderText, requestError } from './texts';
import { findAgentEvent, writeTraceEvent } from './trace-writer';

const LOG = cds.log('orchestrator');

export interface PostingRequest {
  runId: string;
  agentCode: string;
  companyCode: string;
  postingDate: string;
  reference: string;
  currency: string;
  supplier?: string;
  title: string;
  summary: string;
  sources: { description: string; reference: string }[];
  lines: PostingLine[];
}

export interface ClearingRequestInput {
  runId: string;
  agentCode: string;
  companyCode: string;
  bankLine: BankLineInput;
  title: string;
  summary: string;
}

export type RequestOutcome =
  | { kind: 'POSTED' | 'CLEARED'; documentNumber: string; isRepeat: boolean }
  | { kind: 'HELD'; proposalId: string; isRepeat: boolean }
  | { kind: 'DENIED'; text: string };

/** What a held request stores as proposal (R5, R13). */
interface HeldProposal {
  run: Row;
  agent: AgentGrant;
  reference: string;
  reasonCode: string;
  reasonText: TextRef;
  values: Row;
  lines: Row[];
  sources: { description: string; reference: string }[];
}

/** The idempotency key of a request: run, agent and source reference (architecture 7.6; open question 2). */
function requestKey(runId: string, agentCode: string, reference: string): string {
  return `${runId}:${agentCode}:${reference}`;
}

function ledgerOf(run: Row): LedgerPort {
  return bindPorts(String(run.mode) as PortMode).ledger;
}

/** Calls the ledger port; a failure is reported with a plain-language cause and nothing is recorded (R7). */
async function callPort(operation: () => Promise<string>): Promise<string> {
  try {
    return await operation();
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    LOG.warn('ledger port call failed:', cause);
    throw requestError(502, { key: 'posting.portFailed', args: [cause] }, error);
  }
}

/** Checks the permission intersection; a denial writes exactly one PERMISSION_DENIED event (R9). */
async function denial(input: {
  run: Row;
  agent: AgentGrant;
  action: AgentAction;
  companyCodes: string[];
  sourceReference: string;
  now: string;
}): Promise<RequestOutcome | undefined> {
  const { run, agent, action, companyCodes, sourceReference, now } = input;
  const result = checkPermission({ agent, action, companyCodes, snapshot: run.authSnapshot as string | null | undefined });
  if (result.allowed) {
    return undefined;
  }
  await inTransaction(() =>
    writeTraceEvent({
      runId: String(run.ID),
      occurredAt: now,
      actor: agent.technicalUser,
      actorType: 'AGENT',
      actionName: 'PERMISSION_DENIED',
      text: { key: 'trace.permissionDenied', args: [action, companyCodes.join(', '), result.side] },
      sourceReference,
    }),
  );
  return { kind: 'DENIED', text: renderText(result.text) };
}

/** The stored result of an earlier request with the same run, agent and source reference (R6). */
async function repeatOf(
  run: Row,
  agent: AgentGrant,
  reference: string,
  actionName: 'POSTED' | 'CLEARED',
): Promise<RequestOutcome | undefined> {
  const held = await findHeldProposal(String(run.ID), agent.code, reference);
  if (held) {
    return { kind: 'HELD', proposalId: String(held.ID), isRepeat: true };
  }
  const documentNumber = await findAgentEvent({
    runId: String(run.ID),
    actor: agent.technicalUser,
    actionName,
    sourceReference: reference,
  });
  return documentNumber === undefined ? undefined : { kind: actionName, documentNumber, isRepeat: true };
}

/** Stores a PENDING proposal with lines and sources and writes APPROVAL_REQUESTED (R5, R13). */
async function hold(input: HeldProposal, now: string): Promise<RequestOutcome> {
  const { run, agent, reference, reasonCode } = input;
  const ID = cds.utils.uuid();
  const runId = String(run.ID);
  await inTransaction(async () => {
    await cds.run(
      cds.ql.INSERT.into('closeworkspace.Proposals').entries({
        ...input.values,
        ID,
        run_ID: runId,
        agent_code: agent.code,
        reference,
        reasonCode,
        reasonText: renderText(input.reasonText),
        blockersDelta: blockersDelta(),
        status: 'PENDING',
        idempotencyKey: requestKey(runId, agent.code, reference),
        lines: input.lines,
        sources: input.sources.map((source) => ({ description: source.description, reference: source.reference })),
      }),
    );
    await writeTraceEvent({
      runId,
      occurredAt: now,
      actor: agent.technicalUser,
      actorType: 'AGENT',
      actionName: 'APPROVAL_REQUESTED',
      text: { key: 'trace.approvalRequested', args: [String(input.values.title ?? ''), reasonCode] },
      sourceReference: reference,
    });
    await applyKeyFigureEvent(runId, 'STATE_CHANGED');
  });
  return { kind: 'HELD', proposalId: ID, isRepeat: false };
}

/** Records an automatic posting or clearing: one event under the agent, one AUTO_POSTED figure (INT-08, R13). */
async function recordAuto(input: {
  run: Row;
  agent: AgentGrant;
  actionName: 'POSTED' | 'CLEARED';
  documentNumber: string;
  sourceReference: string;
  text: TextRef;
  now: string;
}): Promise<RequestOutcome> {
  const runId = String(input.run.ID);
  await inTransaction(async () => {
    await writeTraceEvent({
      runId,
      occurredAt: input.now,
      actor: input.agent.technicalUser,
      actorType: 'AGENT',
      actionName: input.actionName,
      text: input.text,
      reference: input.documentNumber,
      sourceReference: input.sourceReference,
    });
    await applyKeyFigureEvent(runId, 'AUTO_POSTED');
  });
  return { kind: input.actionName, documentNumber: input.documentNumber, isRepeat: false };
}

/** Reads the run and the requesting agent in their own transaction, never in a caller's request transaction. */
function readRunAndAgent(runId: string, agentCode: string): Promise<{ run: Row; agent: AgentGrant }> {
  return inTransaction(async () => ({ run: await readRun(runId), agent: await readAgent(agentCode) }));
}

/** Reads the settings a posting needs; a missing or invalid one refuses the request (open question 11; decision 4). */
async function postingSettings(): Promise<{ limitCents: number; ranges: [string, string][] }> {
  const limit = parseAutoPostLimit(await readSetting('AUTO_POST_LIMIT'));
  if (!limit.ok) {
    throw requestError(400, limit.text);
  }
  const ranges = parseAccountRanges(await readSetting('PNL_ACCOUNT_RANGES'));
  if (!ranges.ok) {
    throw requestError(400, ranges.text);
  }
  return { limitCents: limit.cents, ranges: ranges.ranges };
}

function debitTotal(lines: PostingLine[]): string {
  return fromCents(lines.reduce((sum, line) => sum + toCents(line.debit), 0));
}

/** The impact values of a held posting (R13): effect on result, anomaly against the supplier's history. */
async function postingImpact(run: Row, request: PostingRequest, ranges: [string, string][]): Promise<Row> {
  const amount = debitTotal(request.lines);
  const supplier = request.supplier;
  const history = supplier
    ? await inTransaction(() => ledgerOf(run).listAccrualHistory(request.companyCode, supplier, String(run.fiscalPeriod), 3))
    : [];
  const flag = anomaly(amount, history);
  return {
    title: request.title,
    summary: request.summary,
    amount,
    currency: request.currency,
    postingDate: request.postingDate,
    effectOnResult: effectOnResult(request.lines, ranges),
    isAnomaly: flag.isAnomaly,
    referenceAverage: flag.referenceAverage,
  };
}

/** Requests a posting for an agent (the tool requestPosting): posts automatically or holds for approval. */
export async function requestPosting(request: PostingRequest, now: string): Promise<RequestOutcome> {
  const { run, agent } = await readRunAndAgent(request.runId, request.agentCode);
  const companyCodes = affectedCompanyCodes(request.companyCode, request.lines);
  const denied = await denial({ run, agent, action: 'POST_JOURNAL_ENTRY', companyCodes, sourceReference: request.reference, now });
  if (denied) {
    return denied;
  }
  const settings = await inTransaction(postingSettings);
  const decided = decidePosting({
    companyCode: request.companyCode,
    currency: request.currency,
    lines: request.lines,
    limitCents: settings.limitCents,
  });
  if (!decided.ok) {
    throw requestError(400, decided.text);
  }
  const repeat = await inTransaction(() => repeatOf(run, agent, request.reference, 'POSTED'));
  if (repeat) {
    return repeat;
  }
  const decision = decided.decision;
  if (decision.outcome === 'HOLD_FOR_APPROVAL') {
    const values = await postingImpact(run, request, settings.ranges);
    const lines = request.lines.map((line) => ({
      companyCode: request.companyCode,
      glAccount: line.glAccount,
      debit: line.debit,
      credit: line.credit,
      currency: request.currency,
      partnerCompanyCode: line.partnerCompanyCode ?? null,
    }));
    const { reasonCode, text } = decision;
    return hold({ run, agent, reference: request.reference, reasonCode, reasonText: text, values, lines, sources: request.sources }, now);
  }
  const documentNumber = await callPort(() =>
    ledgerOf(run).postJournalEntry({
      companyCode: request.companyCode,
      fiscalPeriod: String(run.fiscalPeriod),
      postingDate: request.postingDate,
      reference: request.reference,
      currency: request.currency,
      postedBy: agent.technicalUser,
      idempotencyKey: requestKey(String(run.ID), agent.code, request.reference),
      lines: request.lines.map((line) => ({ glAccount: line.glAccount, debit: line.debit, credit: line.credit })),
    }),
  );
  const amount = formatAmount(toCents(debitTotal(request.lines)));
  return recordAuto({
    run,
    agent,
    actionName: 'POSTED',
    documentNumber,
    sourceReference: request.reference,
    text: { key: 'trace.posted', args: [documentNumber, amount, request.companyCode] },
    now,
  });
}

/** Requests a clearing for an agent (the tool requestClearing): clears on exactly one candidate, else holds (R10). */
export async function requestClearing(request: ClearingRequestInput, now: string): Promise<RequestOutcome> {
  const { run, agent } = await readRunAndAgent(request.runId, request.agentCode);
  const { bankLine, companyCode } = request;
  const denied = await denial({
    run,
    agent,
    action: 'CLEAR_OPEN_ITEM',
    companyCodes: [companyCode],
    sourceReference: bankLine.reference,
    now,
  });
  if (denied) {
    return denied;
  }
  const repeat = await inTransaction(() => repeatOf(run, agent, bankLine.reference, 'CLEARED'));
  if (repeat) {
    return repeat;
  }
  const ledger = ledgerOf(run);
  const candidates = await inTransaction(() =>
    ledger.listOpenItems(companyCode, 'CUSTOMER', {
      businessPartner: bankLine.businessPartner,
      amount: bankLine.amount,
    }),
  );
  const decision = decideClearing(bankLine, candidates);
  if (decision.outcome === 'HOLD_FOR_APPROVAL') {
    const values = {
      title: request.title,
      summary: request.summary,
      amount: bankLine.amount,
      currency: bankLine.currency,
      postingDate: bankLine.valueDate,
      effectOnResult: fromCents(0),
      isAnomaly: false,
      referenceAverage: null,
    };
    const sources = [{ description: renderText({ key: 'source.bankLine', args: [bankLine.reference] }), reference: bankLine.reference }];
    const { reasonCode, text } = decision;
    return hold({ run, agent, reference: bankLine.reference, reasonCode, reasonText: text, values, lines: [], sources }, now);
  }
  const item = decision.openItem;
  const documentNumber = await callPort(() =>
    ledger.clearOpenItem({
      companyCode,
      documentNumber: item.documentNumber,
      bankReference: bankLine.reference,
      clearedBy: agent.technicalUser,
      idempotencyKey: requestKey(String(run.ID), agent.code, bankLine.reference),
    }),
  );
  return recordAuto({
    run,
    agent,
    actionName: 'CLEARED',
    documentNumber,
    sourceReference: bankLine.reference,
    text: { key: 'trace.cleared', args: [item.documentNumber, bankLine.reference, formatAmount(toCents(bankLine.amount))] },
    now,
  });
}
