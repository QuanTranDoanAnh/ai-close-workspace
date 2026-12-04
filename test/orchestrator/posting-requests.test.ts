import cds from '@sap/cds';
import { SimLedgerAdapter } from '../../srv/adapters/sim/ledger.adapter';
import { RequestError } from '../../srv/orchestrator/request-error';
import type { RequestOutcome } from '../../srv/orchestrator/posting-requests';
import { requestPosting } from '../../srv/orchestrator/posting-requests';
import {
  NOW,
  accrualRequest,
  createRun,
  expectReasonsNameRules,
  intercompanyRequest,
  postingRequestFor,
  proposalsOf,
  recordProposals,
  recordedProposals,
  runFigures,
  seedReceipt,
  seedReceipts,
  setSetting,
  traceEvents,
} from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents, readRows } from '../helpers/seed';

const test = cds.test(ROOT);

async function journal(where?: Record<string, unknown>): Promise<Row[]> {
  return readRows('sim.JournalEntries', where);
}

/** Everything a refused request must leave unchanged: journal, proposals, trace events and key figures of the run. */
async function stateOf(runId: string): Promise<unknown> {
  return {
    journal: (await journal()).length,
    proposals: (await proposalsOf(runId)).length,
    events: (await traceEvents(runId)).length,
    figures: await runFigures(runId),
  };
}

function heldId(outcome: RequestOutcome): string {
  if (outcome.kind !== 'HELD') {
    throw new Error(`Expected HELD, got ${outcome.kind}`);
  }
  return outcome.proposalId;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('requestPosting at and above the limit (R1)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  afterAll(recordProposals);

  describe('receipt 4500001001 of 25,000.00 EUR, at the limit', () => {
    let outcome: RequestOutcome;

    beforeAll(async () => {
      outcome = await requestPosting(postingRequestFor(runId, await seedReceipt('4500001001')), NOW);
    });

    it('posts automatically as document 0100000001 (F-04 AC-5, R1)', () => {
      expect(outcome).toMatchObject({ kind: 'POSTED', documentNumber: '0100000001', isRepeat: false });
    });

    it('writes two journal lines with poster AGENT_ACCR_01 (F-04 AC-5, R1)', async () => {
      const lines = await journal({ documentNumber: '0100000001' });
      expect(lines.map((line) => line.postedBy)).toEqual(['AGENT_ACCR_01', 'AGENT_ACCR_01']);
    });

    it('creates no proposal (F-04 AC-5, R1)', async () => {
      expect(await proposalsOf(runId)).toEqual([]);
    });

    it('writes one POSTED event with reference 0100000001 (F-04 AC-5, R1)', async () => {
      const posted = (await traceEvents(runId)).filter((event) => event.actionName === 'POSTED');
      expect(posted.map((event) => event.reference)).toEqual(['0100000001']);
    });
  });

  describe('25,000.01 EUR, just above the limit', () => {
    let outcome: RequestOutcome;
    let journalBefore: number;

    beforeAll(async () => {
      journalBefore = (await journal()).length;
      outcome = await requestPosting(accrualRequest(runId, 'TEST-ABOVE', '25000.01'), NOW);
    });

    it('holds the entry for approval (F-04 AC-6, R1)', () => {
      expect(outcome).toMatchObject({ kind: 'HELD', isRepeat: false });
    });

    it('creates one PENDING proposal with reason code OVER_LIMIT (F-04 AC-6, R1, R5)', async () => {
      const proposals = await proposalsOf(runId);
      expect(proposals.map((row) => [row.ID, row.status, row.reasonCode])).toEqual([[heldId(outcome), 'PENDING', 'OVER_LIMIT']]);
    });

    it('names R1, the amount 25,000.01 and the limit 25,000.00 in the reason text (F-04 AC-6, R1, R5)', async () => {
      const text = String((await proposalsOf(runId))[0]?.reasonText);
      expect(text).toMatch(/\bR1\b/);
      expect(text).toContain('25,000.01');
      expect(text).toContain('25,000.00');
    });

    it('writes no journal line (F-04 AC-6, R1)', async () => {
      expect(await journal()).toHaveLength(journalBefore);
    });
  });
});

describe('requestPosting with the limit as configuration (R1)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  afterAll(recordProposals);

  it('posts receipt 4500001008 of 48,200.00 EUR automatically when AUTO_POST_LIMIT is 50000.00 (F-04 AC-7, R1)', async () => {
    await setSetting('AUTO_POST_LIMIT', '50000.00');
    const outcome = await requestPosting(postingRequestFor(runId, await seedReceipt('4500001008')), NOW);
    expect(outcome).toMatchObject({ kind: 'POSTED', isRepeat: false });
    expect(await proposalsOf(runId)).toEqual([]);
  });
});

describe('requestPosting with an invalid limit or currency (open question 11)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  afterEach(async () => {
    await setSetting('AUTO_POST_LIMIT', '25000.00');
  });

  afterAll(recordProposals);

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['abc', 'abc'],
    ['negative', '-5.00'],
  ])('refuses 4,800.00 EUR with a cause naming AUTO_POST_LIMIT when the setting is %s (F-04 AC-8, R1)', async (_label, value) => {
    await setSetting('AUTO_POST_LIMIT', value);
    const before = await stateOf(runId);
    const request = postingRequestFor(runId, await seedReceipt('4500001002'));
    const failure = await requestPosting(request, NOW).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(RequestError);
    expect(failure).toMatchObject({ status: 400 });
    expect((failure as Error).message).toContain('AUTO_POST_LIMIT');
    expect(await stateOf(runId)).toEqual(before);
  });

  it('refuses a 4,800.00 entry in USD with a cause naming the currency (F-04 AC-8)', async () => {
    const before = await stateOf(runId);
    const request = postingRequestFor(runId, await seedReceipt('4500001002'), { currency: 'USD' });
    const failure = await requestPosting(request, NOW).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(RequestError);
    expect(failure).toMatchObject({ status: 400 });
    expect((failure as Error).message).toMatch(/USD|EUR/);
    expect(await stateOf(runId)).toEqual(before);
  });
});

describe('requestPosting touching a second company code (R2)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
  });

  afterAll(recordProposals);

  describe('the 3,150.00 EUR correction IC-2026-1002 below the limit', () => {
    let outcome: RequestOutcome;

    beforeAll(async () => {
      outcome = await requestPosting(intercompanyRequest(runId), NOW);
    });

    it('holds it with reason code SECOND_COMPANY_CODE (F-04 AC-9, R2, R5)', async () => {
      const held = await proposalsOf(runId);
      expect(held.map((row) => [row.ID, row.status, row.reasonCode])).toEqual([[heldId(outcome), 'PENDING', 'SECOND_COMPANY_CODE']]);
    });

    it('names R2 in the reason text (F-04 AC-9, R2, R5)', async () => {
      expect(String((await proposalsOf(runId))[0]?.reasonText)).toMatch(/\bR2\b/);
    });

    it('posts nothing although 3,150.00 is below the limit (F-04 AC-9, R2)', async () => {
      expect(await journal()).toEqual([]);
    });
  });

  describe('a 30,000.00 EUR correction above the limit', () => {
    let outcome: RequestOutcome;

    beforeAll(async () => {
      outcome = await requestPosting(intercompanyRequest(runId, '30000.00', 'IC-TEST-30000'), NOW);
    });

    it('creates exactly one proposal with reason code SECOND_COMPANY_CODE (F-04 AC-10, R1, R2)', async () => {
      const held = (await proposalsOf(runId)).filter((row) => row.reference === 'IC-TEST-30000');
      expect(held.map((row) => [row.ID, row.reasonCode])).toEqual([[heldId(outcome), 'SECOND_COMPANY_CODE']]);
    });

    it('names both R1 and R2 in the reason text (F-04 AC-10, R1, R2, R5)', async () => {
      const held = (await proposalsOf(runId)).find((row) => row.reference === 'IC-TEST-30000');
      expect(String(held?.reasonText)).toMatch(/\bR1\b/);
      expect(String(held?.reasonText)).toMatch(/\bR2\b/);
    });
  });
});

describe.each([
  ['empty', ''],
  ['unreadable', '{'],
])('requestPosting in a run with an %s permission snapshot (R9)', (_label, authSnapshot) => {
  let runId: string;
  let outcome: RequestOutcome;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun({ authSnapshot });
    outcome = await requestPosting(postingRequestFor(runId, await seedReceipt('4500001002')), NOW);
  });

  afterAll(recordProposals);

  it('denies the 4,800.00 EUR posting of the accruals agent (F-04 AC-15, R9)', () => {
    expect(outcome.kind).toBe('DENIED');
  });

  it('does not pass the posting to the ledger (F-04 AC-15, R9)', async () => {
    expect(await journal()).toEqual([]);
  });

  it('creates no proposal (F-04 AC-15, R9)', async () => {
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('writes exactly one PERMISSION_DENIED event by AGENT_ACCR_01 as AGENT (F-04 AC-15, R9)', async () => {
    const events = await traceEvents(runId);
    expect(events.map((event) => [event.actionName, event.actor, event.actorType])).toEqual([
      ['PERMISSION_DENIED', 'AGENT_ACCR_01', 'AGENT'],
    ]);
  });
});

describe('requestPosting for the eight seeded receipts of 1010, 10/2026 (R1, R5, R13)', () => {
  let runId: string;
  let receipts: Row[];
  let outcomes: RequestOutcome[];

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    receipts = await seedReceipts();
    outcomes = [];
    for (const receipt of receipts) {
      outcomes.push(await requestPosting(postingRequestFor(runId, receipt), NOW));
    }
  });

  afterAll(recordProposals);

  it('requests exactly the eight seeded receipts (F-04 AC-16)', () => {
    expect(receipts.map((receipt) => receipt.purchaseOrder)).toEqual([
      '4500001001',
      '4500001002',
      '4500001003',
      '4500001004',
      '4500001005',
      '4500001006',
      '4500001007',
      '4500001008',
    ]);
  });

  it('posts the seven receipts at or below 25,000.00 EUR as 0100000001 to 0100000007 (F-04 AC-16, R1)', () => {
    expect(outcomes.slice(0, 7).map((outcome) => (outcome.kind === 'POSTED' ? outcome.documentNumber : outcome.kind))).toEqual([
      '0100000001',
      '0100000002',
      '0100000003',
      '0100000004',
      '0100000005',
      '0100000006',
      '0100000007',
    ]);
  });

  it('writes 14 journal lines, all with poster AGENT_ACCR_01 (F-04 AC-16, R1)', async () => {
    const lines = await journal();
    expect(lines).toHaveLength(14);
    expect(new Set(lines.map((line) => line.postedBy))).toEqual(new Set(['AGENT_ACCR_01']));
  });

  it('holds the 48,200.00 EUR receipt as the only proposal, PENDING with OVER_LIMIT (F-04 AC-16, R1, R5)', async () => {
    const proposals = await proposalsOf(runId);
    expect(proposals.map((row) => [row.ID, row.status, row.reasonCode, cents(row.amount), row.currency])).toEqual([
      [heldId(outcomes[7]!), 'PENDING', 'OVER_LIMIT', 4820000, 'EUR'],
    ]);
  });

  it('flags the proposal as anomaly against a reference average of 16,100.00 (F-04 AC-16, R13)', async () => {
    const held = (await proposalsOf(runId))[0];
    expect(held?.isAnomaly).toBeTruthy();
    expect(cents(held?.referenceAverage)).toBe(1610000);
  });

  it('computes an effect on result of -48,200.00 and a blockers change of -1 (F-04 AC-16, R13)', async () => {
    const held = (await proposalsOf(runId))[0];
    expect(cents(held?.effectOnResult)).toBe(-4820000);
    expect(held?.blockersDelta).toBe(-1);
  });

  it('stores a non-empty idempotency key on the proposal (F-04 AC-16, R6)', async () => {
    const held = (await proposalsOf(runId))[0];
    expect(String(held?.idempotencyKey ?? '')).not.toBe('');
  });

  it('stores the lines 51000000 debit and 21900000 credit of 48,200.00 in 1010 (F-04 AC-16, R4)', async () => {
    const held = (await proposalsOf(runId))[0];
    const lines = await readRows('closeworkspace.ProposalLines', { proposal_ID: held?.ID });
    const reduced = lines
      .map((line) => ({ companyCode: line.companyCode, glAccount: line.glAccount, debit: cents(line.debit), credit: cents(line.credit) }))
      .sort((a, b) => String(a.glAccount).localeCompare(String(b.glAccount)));
    expect(reduced).toEqual([
      { companyCode: '1010', glAccount: '21900000', debit: 0, credit: 4820000 },
      { companyCode: '1010', glAccount: '51000000', debit: 4820000, credit: 0 },
    ]);
  });

  it('stores purchase order 4500001008 and material document 5000002008 as sources (F-04 AC-16)', async () => {
    const held = (await proposalsOf(runId))[0];
    const sources = await readRows('closeworkspace.EvidenceItems', { proposal_ID: held?.ID });
    expect(sources.map((source) => source.reference).sort()).toEqual(['4500001008', '5000002008']);
  });

  it('counts postingsAuto = 7 on the run (F-04 AC-16, R13)', async () => {
    expect((await runFigures(runId)).postingsAuto).toBe(7);
  });

  it('writes 7 POSTED and 1 APPROVAL_REQUESTED events, all by AGENT_ACCR_01 as AGENT (F-04 AC-16, R1)', async () => {
    const events = await traceEvents(runId);
    const counts = events.reduce<Record<string, number>>(
      (sum, event) => ({ ...sum, [String(event.actionName)]: (sum[String(event.actionName)] ?? 0) + 1 }),
      {},
    );
    expect(counts).toEqual({ POSTED: 7, APPROVAL_REQUESTED: 1 });
    expect(new Set(events.map((event) => `${String(event.actor)}/${String(event.actorType)}`))).toEqual(new Set(['AGENT_ACCR_01/AGENT']));
  });

  describe('the same eight requests made again (the step runs twice)', () => {
    let before: unknown;
    let repeats: RequestOutcome[];

    beforeAll(async () => {
      before = {
        journal: await journal(),
        proposals: await proposalsOf(runId),
        events: await traceEvents(runId),
        figures: await runFigures(runId),
      };
      repeats = [];
      for (const receipt of receipts) {
        repeats.push(await requestPosting(postingRequestFor(runId, receipt), NOW));
      }
    });

    it('marks every outcome as a repeat (F-04 AC-17, R6)', () => {
      expect(repeats.map((outcome) => (outcome.kind === 'DENIED' ? false : outcome.isRepeat))).toEqual(Array(8).fill(true));
    });

    it('returns the stored document numbers and the stored proposal (F-04 AC-17, R6)', () => {
      expect(
        repeats.map((outcome) =>
          outcome.kind === 'POSTED' ? outcome.documentNumber : outcome.kind === 'HELD' ? outcome.proposalId : outcome.kind,
        ),
      ).toEqual(
        outcomes.map((outcome) =>
          outcome.kind === 'POSTED' ? outcome.documentNumber : outcome.kind === 'HELD' ? outcome.proposalId : outcome.kind,
        ),
      );
    });

    it('writes no journal line, no proposal and no trace event, and postingsAuto stays 7 (F-04 AC-17, R6)', async () => {
      const after = {
        journal: await journal(),
        proposals: await proposalsOf(runId),
        events: await traceEvents(runId),
        figures: await runFigures(runId),
      };
      expect(after).toEqual(before);
      expect(after.figures.postingsAuto).toBe(7);
    });
  });
});

describe('requestPosting when the ledger port fails (R7)', () => {
  let runId: string;
  let failure: unknown;
  let figuresBefore: Awaited<ReturnType<typeof runFigures>>;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    figuresBefore = await runFigures(runId);
    jest
      .spyOn(SimLedgerAdapter.prototype, 'postJournalEntry')
      .mockRejectedValueOnce(new Error('LedgerPort: posting the journal entry failed: connection lost'));
    failure = await requestPosting(postingRequestFor(runId, await seedReceipt('4500001002')), NOW).then(
      () => undefined,
      (error: unknown) => error,
    );
  });

  afterAll(recordProposals);

  it('fails the request of 4,800.00 EUR with a plain-language cause (F-04 AC-22, R7)', () => {
    expect(failure).toBeInstanceOf(RequestError);
    expect(failure).toMatchObject({ status: 502 });
    expect((failure as Error).message.trim()).not.toBe('');
  });

  it('records no journal line and no POSTED event (F-04 AC-22, R7)', async () => {
    expect(await journal()).toEqual([]);
    expect((await traceEvents(runId)).filter((event) => event.actionName === 'POSTED')).toEqual([]);
  });

  it('leaves postingsAuto unchanged (F-04 AC-22, R7)', async () => {
    expect((await runFigures(runId)).postingsAuto).toBe(figuresBefore.postingsAuto);
  });

  it('posts exactly one document when the request is repeated after the port recovers (F-04 AC-22, R6, R7)', async () => {
    const outcome = await requestPosting(postingRequestFor(runId, await seedReceipt('4500001002')), NOW);
    expect(outcome).toMatchObject({ kind: 'POSTED', documentNumber: '0100000001' });
    expect(new Set((await journal()).map((line) => line.documentNumber))).toEqual(new Set(['0100000001']));
    expect((await traceEvents(runId)).filter((event) => event.actionName === 'POSTED')).toHaveLength(1);
  });
});

describe('proposals created by requestPosting (R5)', () => {
  it('carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5)', async () => {
    expectReasonsNameRules(await recordedProposals());
  });
});
