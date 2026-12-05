import cds from '@sap/cds';
import type { PostingRequest } from '../../srv/orchestrator/posting-requests';
import { requestClearing, requestPosting } from '../../srv/orchestrator/posting-requests';
import { approveProposal } from '../../srv/orchestrator/proposal-lifecycle';
import {
  CONTROLLER,
  NOW,
  clearingRequest,
  createRun,
  expectReasonsNameRules,
  intercompanyRequest,
  isoTime,
  postingRequestFor,
  proposalsOf,
  recordedProposals,
  runFigures,
  seedReceipts,
  traceEvents,
} from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents, readRows } from '../helpers/seed';

const test = cds.test(ROOT);

/** The receipt of 12,400.00 EUR the test inserts after the seed (intent 13 check value). */
const EXTRA_RECEIPT = {
  ID: '000000d0-0000-4000-8000-0000000000f1',
  companyCode: '1010',
  fiscalPeriod: '10/2026',
  purchaseOrder: '4500001009',
  materialDocument: '5000002009',
  postingDate: '2026-10-20',
  supplier: 'DS09',
  supplierName: 'Demo Supplier 09',
  description: 'Freight',
  glAccount: '51000000',
  offsetAccount: '21900000',
  amount: '12400.00',
  currency: 'EUR',
};

/** The journal lines of a request, reduced to what R4 says must pass unchanged. */
function expectedLines(request: PostingRequest): unknown[] {
  return request.lines
    .map((line) => ({
      companyCode: request.companyCode,
      postingDate: request.postingDate,
      currency: request.currency,
      glAccount: line.glAccount,
      debit: cents(line.debit),
      credit: cents(line.credit),
    }))
    .sort((a, b) => a.glAccount.localeCompare(b.glAccount));
}

function journalLinesAsRequested(rows: Row[]): unknown[] {
  return rows
    .map((row) => ({
      companyCode: row.companyCode,
      postingDate: row.postingDate,
      currency: row.currency,
      glAccount: String(row.glAccount),
      debit: cents(row.debit),
      credit: cents(row.credit),
    }))
    .sort((a, b) => a.glAccount.localeCompare(b.glAccount));
}

describe('the close run of intent 13: 11 postings and clearings, 9 without a human decision', () => {
  let runId: string;
  const requests: PostingRequest[] = [];
  let technicalUsers: string[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    for (const receipt of await seedReceipts()) {
      requests.push(postingRequestFor(runId, receipt));
    }
    requests.push(intercompanyRequest(runId));
    await cds.run(cds.ql.INSERT.into('sim.Receipts').entries({ ...EXTRA_RECEIPT, createdAt: NOW }));
    const extra = postingRequestFor(runId, EXTRA_RECEIPT);

    for (const request of requests) {
      await requestPosting(request, NOW);
    }
    await requestClearing(clearingRequest(runId), NOW);
    await requestPosting(extra, NOW);
    requests.push(extra);

    for (const held of await proposalsOf(runId)) {
      await approveProposal(String(held.ID), CONTROLLER, NOW);
    }
    technicalUsers = (await readRows('closeworkspace.Agents')).map((agent) => String(agent.technicalUser));
  });

  it('holds exactly two proposals: the 48,200.00 accrual and the 3,150.00 intercompany correction (F-04 AC-31, R1, R2)', async () => {
    const held = (await proposalsOf(runId)).map((row) => [row.reference, row.reasonCode]).sort();
    expect(held).toEqual([
      ['4500001008', 'OVER_LIMIT'],
      ['IC-2026-1002', 'SECOND_COMPANY_CODE'],
    ]);
  });

  it('counts postingsAuto = 9 (F-04 AC-31, R13)', async () => {
    expect((await runFigures(runId)).postingsAuto).toBe(9);
  });

  it('counts postingsApproved = 2 (F-04 AC-31, R13)', async () => {
    expect((await runFigures(runId)).postingsApproved).toBe(2);
  });

  it('creates exactly 10 journal documents (F-04 AC-31, R4)', async () => {
    const numbers = new Set((await readRows('sim.JournalEntries')).map((row) => row.documentNumber));
    expect(numbers.size).toBe(10);
  });

  it('creates exactly 1 clearing document, 1400000001 (F-04 AC-31, R10)', async () => {
    const numbers = (await readRows('sim.OpenItems'))
      .map((row) => row.clearingDocument)
      .filter((value) => typeof value === 'string' && value !== '');
    expect(numbers).toEqual(['1400000001']);
  });

  it('keeps amount, account, company code, currency and date of every request unchanged in the journal (F-04 AC-31, R4)', async () => {
    for (const request of requests) {
      const rows = await readRows('sim.JournalEntries', { reference: request.reference });
      expect({ reference: request.reference, lines: journalLinesAsRequested(rows) }).toEqual({
        reference: request.reference,
        lines: expectedLines(request),
      });
    }
  });

  it('gives every journal document exactly the numbers the ledger returned, 0100000001 to 0100000010 (F-04 AC-31, R4)', async () => {
    const numbers = [...new Set((await readRows('sim.JournalEntries')).map((row) => String(row.documentNumber)))].sort();
    expect(numbers).toEqual(Array.from({ length: 10 }, (_, index) => String(100000001 + index).padStart(10, '0')));
  });

  it('records time, actor, actor type and action name on every trace event of the run (F-04 AC-32)', async () => {
    for (const event of await traceEvents(runId)) {
      expect(isoTime(event.occurredAt)).toBe(isoTime(NOW));
      expect(String(event.actor ?? '')).not.toBe('');
      expect(['AGENT', 'HUMAN']).toContain(event.actorType);
      expect(String(event.actionName ?? '')).not.toBe('');
    }
  });

  it('writes 10 POSTED, 1 CLEARED, 2 APPROVAL_REQUESTED and 2 APPROVED events (F-04 AC-32)', async () => {
    const counts = (await traceEvents(runId)).reduce<Record<string, number>>(
      (sum, event) => ({ ...sum, [String(event.actionName)]: (sum[String(event.actionName)] ?? 0) + 1 }),
      {},
    );
    expect(counts).toEqual({ POSTED: 10, CLEARED: 1, APPROVAL_REQUESTED: 2, APPROVED: 2 });
  });

  it('gives every POSTED and CLEARED event the document number as reference (F-04 AC-32)', async () => {
    const events = await traceEvents(runId);
    const posted = events.filter((event) => event.actionName === 'POSTED').map((event) => String(event.reference));
    const cleared = events.filter((event) => event.actionName === 'CLEARED').map((event) => String(event.reference));
    const journalNumbers = [...new Set((await readRows('sim.JournalEntries')).map((row) => String(row.documentNumber)))];
    expect(posted.sort()).toEqual(journalNumbers.sort());
    expect(cleared).toEqual(['1400000001']);
  });

  it('records every agent action under a technical user with actor type AGENT, never a human (F-04 AC-32, R3)', async () => {
    const agentActions = (await traceEvents(runId)).filter((event) =>
      ['POSTED', 'CLEARED', 'APPROVAL_REQUESTED'].includes(String(event.actionName)),
    );
    expect(agentActions.length).toBe(13);
    for (const event of agentActions) {
      expect(event.actorType).toBe('AGENT');
      expect(technicalUsers).toContain(event.actor);
    }
  });

  it('records every human decision with actor type HUMAN and the controller as actor (F-04 AC-32, R3)', async () => {
    const decisions = (await traceEvents(runId)).filter((event) => event.actionName === 'APPROVED');
    expect(decisions.map((event) => [event.actor, event.actorType])).toEqual([
      ['controller', 'HUMAN'],
      ['controller', 'HUMAN'],
    ]);
  });

  it('gives every proposal a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5)', async () => {
    expectReasonsNameRules(await recordedProposals());
  });
});
