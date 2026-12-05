import cds from '@sap/cds';
import { bindPorts } from '../../srv/adapters/index';
import type { RequestOutcome } from '../../srv/orchestrator/posting-requests';
import { requestClearing } from '../../srv/orchestrator/posting-requests';
import {
  NOW,
  clearingRequest,
  createRun,
  expectReasonsNameRules,
  proposalsOf,
  recordProposals,
  recordedProposals,
  runFigures,
  traceEvents,
} from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);

/** Document numbers of the uncleared customer items of DC03 in 1010, read through the ledger port. */
async function openDc03Items(): Promise<string[]> {
  const items = await bindPorts('SIMULATED').ledger.listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' });
  return items.map((item) => item.documentNumber).sort();
}

/** Clearing document numbers issued in the simulated store. */
async function clearingDocuments(): Promise<string[]> {
  const rows = await readRows('sim.OpenItems');
  return rows
    .map((row) => row.clearingDocument)
    .filter((value) => typeof value === 'string' && value !== '')
    .map(String);
}

describe('requestClearing of the seeded bank line TRF-77310 (R10)', () => {
  let runId: string;
  let outcome: RequestOutcome;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    outcome = await requestClearing(clearingRequest(runId), NOW);
  });

  afterAll(recordProposals);

  it('clears automatically with clearing document 1400000001 (F-04 AC-11, R10)', () => {
    expect(outcome).toMatchObject({ kind: 'CLEARED', documentNumber: '1400000001', isRepeat: false });
  });

  it('clears open item 9000000931 and leaves 9000001032 of 2,210.00 open (F-04 AC-11, R10)', async () => {
    expect(await openDc03Items()).toEqual(['9000001032']);
  });

  it('writes one CLEARED event by AGENT_AR_01 as AGENT with reference 1400000001 (F-04 AC-11, R10)', async () => {
    const events = await traceEvents(runId);
    expect(events.map((event) => [event.actionName, event.actor, event.actorType, event.reference])).toEqual([
      ['CLEARED', 'AGENT_AR_01', 'AGENT', '1400000001'],
    ]);
  });

  it('creates no proposal (F-04 AC-11, R10)', async () => {
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('counts the clearing as an automatic posting (F-04 AC-11, R13)', async () => {
    expect((await runFigures(runId)).postingsAuto).toBe(1);
  });

  it('returns the stored clearing as a repeat with no new event, no proposal and no figure change (F-04 AC-11, R6, R10)', async () => {
    const eventsBefore = await traceEvents(runId);
    const figuresBefore = await runFigures(runId);
    const repeat = await requestClearing(clearingRequest(runId), NOW);
    expect(repeat).toMatchObject({ kind: 'CLEARED', documentNumber: '1400000001', isRepeat: true });
    expect(await traceEvents(runId)).toEqual(eventsBefore);
    expect(await proposalsOf(runId)).toEqual([]);
    expect(await runFigures(runId)).toEqual(figuresBefore);
  });
});

describe('requestClearing with two candidates of the same partner and amount (R10)', () => {
  let runId: string;
  let outcome: RequestOutcome;

  beforeAll(async () => {
    await test.data.reset();
    await cds.run(
      cds.ql.INSERT.into('sim.OpenItems').entries({
        ID: cds.utils.uuid(),
        companyCode: '1010',
        fiscalPeriod: '10/2026',
        documentNumber: '9000001099',
        postingDate: '2026-10-15',
        dueDate: '2026-11-14',
        accountType: 'CUSTOMER',
        businessPartner: 'DC03',
        businessPartnerName: 'Demo Customer 03',
        partnerCompanyCode: null,
        reference: 'INV-90099',
        glAccount: '12100000',
        amount: '6480.00',
        currency: 'EUR',
        isCleared: false,
      }),
    );
    runId = await createRun();
    outcome = await requestClearing(clearingRequest(runId), NOW);
  });

  afterAll(recordProposals);

  it('holds the clearing as one proposal with reason code NO_UNIQUE_MATCH (F-04 AC-12, R10, R5)', async () => {
    expect(outcome.kind).toBe('HELD');
    const proposals = await proposalsOf(runId);
    expect(proposals.map((row) => [row.status, row.reasonCode])).toEqual([['PENDING', 'NO_UNIQUE_MATCH']]);
  });

  it('names R10 in the reason text (F-04 AC-12, R10, R5)', async () => {
    expect(String((await proposalsOf(runId))[0]?.reasonText)).toMatch(/\bR10\b/);
  });

  it('leaves both 6,480.00 items of DC03 open (F-04 AC-12, R10)', async () => {
    expect(await openDc03Items()).toEqual(['9000000931', '9000001032', '9000001099']);
  });

  it('issues no clearing document (F-04 AC-12, R10)', async () => {
    expect(await clearingDocuments()).toEqual([]);
  });

  it('writes no CLEARED event (F-04 AC-12, R10)', async () => {
    expect((await traceEvents(runId)).filter((event) => event.actionName === 'CLEARED')).toEqual([]);
  });
});

describe('requestClearing of a 6,480.01 EUR bank line of DC03 without candidate (R10)', () => {
  let runId: string;
  let outcome: RequestOutcome;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    outcome = await requestClearing(clearingRequest(runId, { amount: '6480.01', reference: 'TRF-77399' }), NOW);
  });

  afterAll(recordProposals);

  it('holds the clearing with reason code NO_UNIQUE_MATCH (F-04 AC-13, R10, R5)', async () => {
    expect(outcome.kind).toBe('HELD');
    expect((await proposalsOf(runId)).map((row) => row.reasonCode)).toEqual(['NO_UNIQUE_MATCH']);
  });

  it('clears nothing (F-04 AC-13, R10)', async () => {
    expect(await openDc03Items()).toEqual(['9000000931', '9000001032']);
    expect(await clearingDocuments()).toEqual([]);
  });
});

describe('proposals created by requestClearing (R5)', () => {
  it('carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5)', async () => {
    expectReasonsNameRules(await recordedProposals());
  });
});
