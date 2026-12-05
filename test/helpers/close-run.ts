import cds from '@sap/cds';
import type { Decider } from '../../srv/policy/decision-rules';
import { snapshotForController } from '../../srv/policy/permission-check';
import type { ClearingRequestInput, PostingRequest } from '../../srv/orchestrator/posting-requests';
import type { Row } from './seed';
import { readRows } from './seed';

/** The fixed time of the F-04 criteria, passed in as `now`. */
export const NOW = '2026-10-31T10:00:00Z';
/** The posting date of every request of the F-04 criteria. */
export const POSTING_DATE = '2026-10-31';
export const COMPANY_CODE = '1010';
export const PERIOD = '10/2026';

/** The demo controller as decider: role Controller, company codes 1010 and 1710 (open questions 1 and 10). */
export const CONTROLLER: Decider = { id: 'controller', isController: true, companyCodes: ['1010', '1710'] };

/** The rule each reason code must name in its reason text (R5, AC-34). */
export const RULE_BY_REASON: Record<string, string> = { OVER_LIMIT: 'R1', SECOND_COMPANY_CODE: 'R2', NO_UNIQUE_MATCH: 'R10' };

/** The default permission snapshot of the test run: the demo controller with 1010 and 1710 and all actions. */
export function defaultSnapshot(): string {
  return snapshotForController('controller', ['1010', '1710']);
}

/** Inserts the test run (1010, 10/2026, simulated, started by the demo controller) and returns its ID. */
export async function createRun(options: { authSnapshot?: string | null } = {}): Promise<string> {
  const ID = cds.utils.uuid();
  const authSnapshot = 'authSnapshot' in options ? options.authSnapshot : defaultSnapshot();
  await cds.run(
    cds.ql.INSERT.into('closeworkspace.Runs').entries({
      ID,
      title: 'Close October 2026 for company code 1010',
      goalText: 'Close October for company code 1010 and show me what is blocking',
      scenario: 'CLOSE_STATUS',
      companyCode: COMPANY_CODE,
      fiscalPeriod: PERIOD,
      mode: 'SIMULATED',
      status: 'RUNNING',
      startedBy: 'controller',
      authSnapshot,
    }),
  );
  return ID;
}

/** Sets a setting; `undefined` removes the row (the setting is missing). */
export async function setSetting(code: string, value: string | undefined): Promise<void> {
  await cds.run(cds.ql.DELETE.from('closeworkspace.Settings').where({ code }));
  if (value !== undefined) {
    await cds.run(cds.ql.INSERT.into('closeworkspace.Settings').entries({ code, value }));
  }
}

/** The seeded receipts of 1010, 10/2026 in seed order (posting date, material document). */
export async function seedReceipts(): Promise<Row[]> {
  const rows = await readRows('sim.Receipts', { companyCode: COMPANY_CODE, fiscalPeriod: PERIOD });
  return [...rows].sort(
    (a, b) =>
      String(a.postingDate).localeCompare(String(b.postingDate)) || String(a.materialDocument).localeCompare(String(b.materialDocument)),
  );
}

/** The seeded receipt with the given purchase order. */
export async function seedReceipt(purchaseOrder: string): Promise<Row> {
  const rows = await readRows('sim.Receipts', { purchaseOrder });
  const row = rows[0];
  if (!row) {
    throw new Error(`No seeded receipt ${purchaseOrder}`);
  }
  return row;
}

function amountText(value: unknown): string {
  return typeof value === 'number' ? value.toFixed(2) : String(value);
}

/** The accruals agent's posting request for a sim.Receipts row, dated 2026-10-31 (R4: values pass through unchanged). */
export function postingRequestFor(runId: string, receipt: Row, overrides: Partial<PostingRequest> = {}): PostingRequest {
  const amount = amountText(receipt.amount);
  return {
    runId,
    agentCode: 'ACCRUALS',
    companyCode: String(receipt.companyCode),
    postingDate: POSTING_DATE,
    reference: String(receipt.purchaseOrder),
    currency: String(receipt.currency),
    supplier: String(receipt.supplier),
    title: `Accrual for ${String(receipt.description)}`,
    summary: `Goods received without invoice, purchase order ${String(receipt.purchaseOrder)}`,
    sources: [
      { description: 'Purchase order', reference: String(receipt.purchaseOrder) },
      { description: 'Material document', reference: String(receipt.materialDocument) },
    ],
    lines: [
      { glAccount: String(receipt.glAccount), debit: amount, credit: '0.00' },
      { glAccount: String(receipt.offsetAccount), debit: '0.00', credit: amount },
    ],
    ...overrides,
  };
}

/** An accrual request of the accruals agent with an own reference and amount (debit 51000000, credit 21900000, 1010). */
export function accrualRequest(runId: string, reference: string, amount: string, supplier = 'DS01'): PostingRequest {
  return {
    runId,
    agentCode: 'ACCRUALS',
    companyCode: COMPANY_CODE,
    postingDate: POSTING_DATE,
    reference,
    currency: 'EUR',
    supplier,
    title: `Accrual ${reference}`,
    summary: `Accrual of ${amount} EUR`,
    sources: [{ description: 'Purchase order', reference }],
    lines: [
      { glAccount: '51000000', debit: amount, credit: '0.00' },
      { glAccount: '21900000', debit: '0.00', credit: amount },
    ],
  };
}

/** The intercompany agent's balanced correction for IC-2026-1002: lines in 1010 with partner company code 1710 (open question 5). */
export function intercompanyRequest(runId: string, amount = '3150.00', reference = 'IC-2026-1002'): PostingRequest {
  return {
    runId,
    agentCode: 'INTERCOMPANY',
    companyCode: COMPANY_CODE,
    postingDate: POSTING_DATE,
    reference,
    currency: 'EUR',
    title: `Intercompany correction ${reference}`,
    summary: `Correction of the intercompany difference ${reference} with company code 1710`,
    sources: [{ description: 'Intercompany open item', reference }],
    lines: [
      { glAccount: '21100000', debit: amount, credit: '0.00', partnerCompanyCode: '1710' },
      { glAccount: '14100000', debit: '0.00', credit: amount, partnerCompanyCode: '1710' },
    ],
  };
}

/** The receivables agent's clearing request for the seeded bank line TRF-77310 (DC03, 6,480.00 EUR), with overrides of the line. */
export function clearingRequest(runId: string, bankLine: Partial<ClearingRequestInput['bankLine']> = {}): ClearingRequestInput {
  return {
    runId,
    agentCode: 'RECEIVABLES',
    companyCode: COMPANY_CODE,
    bankLine: { reference: 'TRF-77310', businessPartner: 'DC03', amount: '6480.00', currency: 'EUR', valueDate: '2026-10-02', ...bankLine },
    title: 'Clear the payment of Demo Customer 03',
    summary: 'Bank line TRF-77310 of Demo Customer 03',
  };
}

/** The key figures of a run. */
export async function runFigures(
  runId: string,
): Promise<{ postingsAuto: number; postingsApproved: number; blockersNow: unknown; changeCounter: number }> {
  const run = (await readRows('closeworkspace.Runs', { ID: runId }))[0];
  if (!run) {
    throw new Error(`No run ${runId}`);
  }
  return {
    postingsAuto: Number(run.postingsAuto),
    postingsApproved: Number(run.postingsApproved),
    blockersNow: run.blockersNow,
    changeCounter: Number(run.changeCounter),
  };
}

/** The trace events of a run, oldest first (by time, then by creation). */
export async function traceEvents(runId: string): Promise<Row[]> {
  const rows = await readRows('closeworkspace.TraceEvents', { run_ID: runId });
  return [...rows].sort(
    (a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)) || String(a.createdAt).localeCompare(String(b.createdAt)),
  );
}

/** The proposals of a run. */
export async function proposalsOf(runId: string): Promise<Row[]> {
  return readRows('closeworkspace.Proposals', { run_ID: runId });
}

/** One proposal by ID. */
export async function proposal(id: string): Promise<Row> {
  const row = (await readRows('closeworkspace.Proposals', { ID: id }))[0];
  if (!row) {
    throw new Error(`No proposal ${id}`);
  }
  return row;
}

/** The time of a timestamp value as ISO string, for comparison with NOW. */
export function isoTime(value: unknown): string {
  return new Date(String(value)).toISOString();
}

const recorded = new Map<string, Row>();

/** Remembers all proposals currently stored, so that the AC-34 test of a file still sees them after a data reset. */
export async function recordProposals(): Promise<void> {
  for (const row of await readRows('closeworkspace.Proposals')) {
    recorded.set(String(row.ID), row);
  }
}

/** All proposals remembered by recordProposals, plus those stored now. */
export async function recordedProposals(): Promise<Row[]> {
  await recordProposals();
  return [...recorded.values()];
}

/** Asserts that every proposal has a reason code and a reason text naming the rule of its code (R5, AC-34). */
export function expectReasonsNameRules(proposals: Row[]): void {
  expect(proposals.length).toBeGreaterThan(0);
  for (const row of proposals) {
    const code = String(row.reasonCode ?? '');
    const text = String(row.reasonText ?? '');
    expect(code).not.toBe('');
    expect(text.trim()).not.toBe('');
    const rule = RULE_BY_REASON[code];
    expect(rule).toBeDefined();
    expect(text).toMatch(new RegExp(`\\b${rule ?? '-'}\\b`));
  }
}
