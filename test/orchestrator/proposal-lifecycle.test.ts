import cds from '@sap/cds';
import { SimLedgerAdapter } from '../../srv/adapters/sim/ledger.adapter';
import type { Decider } from '../../srv/policy/decision-rules';
import type { RequestOutcome } from '../../srv/orchestrator/posting-requests';
import { requestClearing, requestPosting } from '../../srv/orchestrator/posting-requests';
import { approveProposal, rejectProposal, reopenProposal, reverseProposal } from '../../srv/orchestrator/proposal-lifecycle';
import {
  CONTROLLER,
  NOW,
  accrualRequest,
  clearingRequest,
  createRun,
  expectReasonsNameRules,
  isoTime,
  postingRequestFor,
  proposal,
  recordProposals,
  recordedProposals,
  runFigures,
  seedReceipt,
  seedReceipts,
  traceEvents,
} from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);

function heldId(outcome: RequestOutcome): string {
  if (outcome.kind !== 'HELD') {
    throw new Error(`Expected HELD, got ${outcome.kind}`);
  }
  return outcome.proposalId;
}

/** Posts the seven receipts at or below the limit and returns the ID of the pending 48,200.00 EUR proposal. */
async function eightReceipts(runId: string): Promise<string> {
  let held = '';
  for (const receipt of await seedReceipts()) {
    const outcome = await requestPosting(postingRequestFor(runId, receipt), NOW);
    if (outcome.kind === 'HELD') {
      held = outcome.proposalId;
    }
  }
  return held;
}

async function journal(where?: Record<string, unknown>): Promise<Row[]> {
  return readRows('sim.JournalEntries', where);
}

/** The rejection of a call, or undefined when it resolves. */
async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('approveProposal: the 48,200.00 EUR proposal after the seven automatic postings (R3)', () => {
  let runId: string;
  let proposalId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    proposalId = await eightReceipts(runId);
  });

  afterAll(recordProposals);

  it.each(['AGENT_ACCR_01', 'AGENT_ICO_01'])(
    'refuses %s as decider with 403 and keeps the proposal PENDING (F-04 AC-18, R3)',
    async (id) => {
      const agent: Decider = { id, isController: true, companyCodes: ['1010', '1710'] };
      const eventsBefore = await traceEvents(runId);
      expect(await failureOf(approveProposal(proposalId, agent, NOW))).toMatchObject({ status: 403 });
      expect((await proposal(proposalId)).status).toBe('PENDING');
      expect(await traceEvents(runId)).toEqual(eventsBefore);
    },
  );

  describe('the demo controller approves', () => {
    let result: Record<string, unknown>;
    let eventsBefore: Row[];
    let figuresBefore: Awaited<ReturnType<typeof runFigures>>;

    beforeAll(async () => {
      eventsBefore = await traceEvents(runId);
      figuresBefore = await runFigures(runId);
      result = (await approveProposal(proposalId, CONTROLLER, NOW)) as unknown as Record<string, unknown>;
    });

    it('returns the proposal with status POSTED and document number 0100000008 (F-04 AC-20, R3)', () => {
      expect(result).toMatchObject({ status: 'POSTED', documentNumber: '0100000008' });
    });

    it('stores status POSTED, document 0100000008, decided by controller at 2026-10-31T10:00:00Z (F-04 AC-20, R3)', async () => {
      const stored = await proposal(proposalId);
      expect([stored.status, stored.documentNumber, stored.decidedBy, isoTime(stored.decidedAt)]).toEqual([
        'POSTED',
        '0100000008',
        'controller',
        isoTime(NOW),
      ]);
    });

    it('posts the journal lines of 0100000008 under AGENT_ACCR_01, not the controller (F-04 AC-20, R3)', async () => {
      const lines = await journal({ documentNumber: '0100000008' });
      expect(lines.map((line) => line.postedBy)).toEqual(['AGENT_ACCR_01', 'AGENT_ACCR_01']);
    });

    it('writes APPROVED by controller as HUMAN, then POSTED by AGENT_ACCR_01 as AGENT with reference 0100000008 (F-04 AC-20, R3)', async () => {
      const added = (await traceEvents(runId)).slice(eventsBefore.length);
      expect(added.map((event) => [event.actionName, event.actor, event.actorType])).toEqual([
        ['APPROVED', 'controller', 'HUMAN'],
        ['POSTED', 'AGENT_ACCR_01', 'AGENT'],
      ]);
      expect(added[1]?.reference).toBe('0100000008');
    });

    it('counts postingsApproved = 1 and raises changeCounter (F-04 AC-20, R13)', async () => {
      const figures = await runFigures(runId);
      expect(figures.postingsApproved).toBe(1);
      expect(figures.changeCounter).toBeGreaterThan(figuresBefore.changeCounter);
    });

    it('returns the proposal unchanged when approve is called again (F-04 AC-21, R6)', async () => {
      const storedBefore = await proposal(proposalId);
      const events = await traceEvents(runId);
      const figures = await runFigures(runId);
      const repeat = (await approveProposal(proposalId, CONTROLLER, NOW)) as unknown as Record<string, unknown>;
      expect(repeat).toMatchObject({ status: 'POSTED', documentNumber: '0100000008' });
      expect(await proposal(proposalId)).toEqual(storedBefore);
      expect(await journal({ documentNumber: '0100000008' })).toHaveLength(2);
      expect(await traceEvents(runId)).toEqual(events);
      expect((await runFigures(runId)).postingsApproved).toBe(figures.postingsApproved);
    });
  });

  describe('the controller reverses the posted proposal (open question 3)', () => {
    let keyBefore: unknown;
    let eventsBefore: Row[];

    beforeAll(async () => {
      keyBefore = (await proposal(proposalId)).idempotencyKey;
      eventsBefore = await traceEvents(runId);
      await reverseProposal(proposalId, CONTROLLER, NOW);
    });

    it('sets the proposal back to PENDING with no document number (F-04 AC-26)', async () => {
      const stored = await proposal(proposalId);
      expect([stored.status, stored.documentNumber ?? null]).toEqual(['PENDING', null]);
    });

    it('issues a new idempotency key (F-04 AC-26, R6)', async () => {
      const key = (await proposal(proposalId)).idempotencyKey;
      expect(String(key ?? '')).not.toBe('');
      expect(key).not.toBe(keyBefore);
    });

    it('writes one REVERSED event by controller as HUMAN with reference 0100000008 (F-04 AC-26)', async () => {
      const added = (await traceEvents(runId)).slice(eventsBefore.length);
      expect(added.map((event) => [event.actionName, event.actor, event.actorType, event.reference])).toEqual([
        ['REVERSED', 'controller', 'HUMAN', '0100000008'],
      ]);
    });

    it('sets postingsApproved back to 0 (F-04 AC-26, R13)', async () => {
      expect((await runFigures(runId)).postingsApproved).toBe(0);
    });

    it('posts a new document 0100000009 on the next approve (F-04 AC-26, R6)', async () => {
      const result = (await approveProposal(proposalId, CONTROLLER, NOW)) as unknown as Record<string, unknown>;
      expect(result).toMatchObject({ status: 'POSTED', documentNumber: '0100000009' });
      expect(await journal({ documentNumber: '0100000009' })).toHaveLength(2);
    });
  });
});

describe('approveProposal called twice at the same time (R6)', () => {
  let runId: string;
  let proposalId: string;
  let figuresBefore: Awaited<ReturnType<typeof runFigures>>;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    proposalId = heldId(await requestPosting(postingRequestFor(runId, await seedReceipt('4500001008')), NOW));
    figuresBefore = await runFigures(runId);
    await Promise.allSettled([approveProposal(proposalId, CONTROLLER, NOW), approveProposal(proposalId, CONTROLLER, NOW)]);
  });

  afterAll(recordProposals);

  it('yields exactly one journal document (F-04 AC-21, R6)', async () => {
    const lines = await journal({ reference: '4500001008' });
    expect(lines).toHaveLength(2);
    expect(new Set(lines.map((line) => line.documentNumber)).size).toBe(1);
  });

  it('stores that document number on the POSTED proposal (F-04 AC-21, R6)', async () => {
    const lines = await journal({ reference: '4500001008' });
    const stored = await proposal(proposalId);
    expect([stored.status, stored.documentNumber]).toEqual(['POSTED', lines[0]?.documentNumber]);
  });

  it('writes one APPROVED and one POSTED event (F-04 AC-21, R6)', async () => {
    const actions = (await traceEvents(runId)).map((event) => event.actionName).filter((name) => name === 'APPROVED' || name === 'POSTED');
    expect(actions.sort()).toEqual(['APPROVED', 'POSTED']);
  });

  it('raises postingsApproved by exactly one (F-04 AC-21, R6)', async () => {
    expect((await runFigures(runId)).postingsApproved).toBe(figuresBefore.postingsApproved + 1);
  });
});

describe('approveProposal when the ledger port fails (R7)', () => {
  let runId: string;
  let proposalId: string;
  let failure: unknown;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    proposalId = heldId(await requestPosting(postingRequestFor(runId, await seedReceipt('4500001008')), NOW));
    jest
      .spyOn(SimLedgerAdapter.prototype, 'postJournalEntry')
      .mockRejectedValueOnce(new Error('LedgerPort: posting the journal entry failed: connection lost'));
    failure = await failureOf(approveProposal(proposalId, CONTROLLER, NOW));
  });

  afterAll(recordProposals);

  it('fails the approval with a plain-language cause (F-04 AC-23, R7)', () => {
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({ status: 502 });
    expect((failure as Error).message.trim()).not.toBe('');
  });

  it('leaves the proposal APPROVED without a document number (F-04 AC-23, R7; open question 4)', async () => {
    const stored = await proposal(proposalId);
    expect([stored.status, stored.documentNumber ?? null]).toEqual(['APPROVED', null]);
  });

  it('writes one APPROVED event and no POSTED event (F-04 AC-23, R7)', async () => {
    const actions = (await traceEvents(runId)).map((event) => event.actionName);
    expect(actions.filter((name) => name === 'APPROVED')).toHaveLength(1);
    expect(actions.filter((name) => name === 'POSTED')).toHaveLength(0);
  });

  it('writes no journal line (F-04 AC-23, R7)', async () => {
    expect(await journal()).toEqual([]);
  });

  it('posts exactly one document on the second approve, with no second APPROVED event (F-04 AC-23, R6, R7)', async () => {
    const result = (await approveProposal(proposalId, CONTROLLER, NOW)) as unknown as Record<string, unknown>;
    expect(result).toMatchObject({ status: 'POSTED', documentNumber: '0100000001' });
    expect(await journal()).toHaveLength(2);
    const actions = (await traceEvents(runId)).map((event) => event.actionName);
    expect(actions.filter((name) => name === 'APPROVED')).toHaveLength(1);
    expect(actions.filter((name) => name === 'POSTED')).toHaveLength(1);
  });
});

describe('rejectProposal and reopenProposal', () => {
  let runId: string;
  let proposalId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    proposalId = heldId(await requestPosting(postingRequestFor(runId, await seedReceipt('4500001008')), NOW));
    await rejectProposal(proposalId, CONTROLLER, NOW);
  });

  afterAll(recordProposals);

  it('sets status REJECTED with decider controller and time 2026-10-31T10:00:00Z (F-04 AC-24, R3)', async () => {
    const stored = await proposal(proposalId);
    expect([stored.status, stored.decidedBy, isoTime(stored.decidedAt)]).toEqual(['REJECTED', 'controller', isoTime(NOW)]);
  });

  it('writes no journal line on reject (F-04 AC-24)', async () => {
    expect(await journal()).toEqual([]);
  });

  it('writes a REJECTED event by controller as HUMAN (F-04 AC-24)', async () => {
    const rejected = (await traceEvents(runId)).filter((event) => event.actionName === 'REJECTED');
    expect(rejected.map((event) => [event.actor, event.actorType])).toEqual([['controller', 'HUMAN']]);
  });

  describe('the controller reopens the rejected proposal', () => {
    beforeAll(async () => {
      await reopenProposal(proposalId, CONTROLLER, NOW);
    });

    it('sets status PENDING (F-04 AC-27)', async () => {
      expect((await proposal(proposalId)).status).toBe('PENDING');
    });

    it('writes a REOPENED event by controller as HUMAN (F-04 AC-27)', async () => {
      const reopened = (await traceEvents(runId)).filter((event) => event.actionName === 'REOPENED');
      expect(reopened.map((event) => [event.actor, event.actorType])).toEqual([['controller', 'HUMAN']]);
    });

    it('posts exactly one document on a later approve (F-04 AC-27, R6)', async () => {
      const result = (await approveProposal(proposalId, CONTROLLER, NOW)) as unknown as Record<string, unknown>;
      expect(result).toMatchObject({ status: 'POSTED' });
      const lines = await journal();
      expect(lines).toHaveLength(2);
      expect(new Set(lines.map((line) => line.documentNumber))).toEqual(new Set([result.documentNumber]));
    });
  });
});

describe('refused transitions (architecture 7.4 as amended)', () => {
  let runId: string;
  const ids: Record<'pending' | 'rejected' | 'posted' | 'noUniqueMatch', string> = {
    pending: '',
    rejected: '',
    posted: '',
    noUniqueMatch: '',
  };

  /** Status of every proposal, events and key figures of the run: what a refusal must leave unchanged. */
  async function stateOf(): Promise<unknown> {
    const statuses: Record<string, unknown> = {};
    for (const [name, id] of Object.entries(ids)) {
      const stored = await proposal(id);
      statuses[name] = [stored.status, stored.documentNumber ?? null, stored.decidedBy ?? null];
    }
    return { statuses, events: await traceEvents(runId), figures: await runFigures(runId), journal: (await journal()).length };
  }

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    ids.pending = heldId(await requestPosting(accrualRequest(runId, 'TEST-PENDING', '30000.00'), NOW));
    ids.rejected = heldId(await requestPosting(accrualRequest(runId, 'TEST-REJECTED', '31000.00'), NOW));
    ids.posted = heldId(await requestPosting(accrualRequest(runId, 'TEST-POSTED', '32000.00'), NOW));
    ids.noUniqueMatch = heldId(await requestClearing(clearingRequest(runId, { amount: '6480.01', reference: 'TRF-77399' }), NOW));
    await rejectProposal(ids.rejected, CONTROLLER, NOW);
    await approveProposal(ids.posted, CONTROLLER, NOW);
  });

  afterAll(recordProposals);

  it.each([
    ['approve', 'rejected', approveProposal],
    ['reject', 'posted', rejectProposal],
    ['reverse', 'pending', reverseProposal],
    ['reopen', 'pending', reopenProposal],
    ['reopen', 'posted', reopenProposal],
  ] as const)('refuses %s on the %s proposal with 409 and changes nothing (F-04 AC-25)', async (_action, state, call) => {
    const before = await stateOf();
    expect(await failureOf(call(ids[state], CONTROLLER, NOW))).toMatchObject({ status: 409 });
    expect(await stateOf()).toEqual(before);
  });

  it('refuses approve on a NO_UNIQUE_MATCH clearing proposal with 409 and changes nothing (F-04 AC-25, R10; open question 13)', async () => {
    const before = await stateOf();
    expect(await failureOf(approveProposal(ids.noUniqueMatch, CONTROLLER, NOW))).toMatchObject({ status: 409 });
    expect(await stateOf()).toEqual(before);
  });

  it.each([
    ['approve', approveProposal],
    ['reject', rejectProposal],
    ['reverse', reverseProposal],
    ['reopen', reopenProposal],
  ] as const)('answers %s on an unknown proposal ID with 404 and changes nothing (F-04 AC-25)', async (_action, call) => {
    const before = await stateOf();
    expect(await failureOf(call('00000000-0000-4000-8000-0000000000ff', CONTROLLER, NOW))).toMatchObject({ status: 404 });
    expect(await stateOf()).toEqual(before);
  });
});

describe('proposals created by the lifecycle tests (R5)', () => {
  it('carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5)', async () => {
    expectReasonsNameRules(await recordedProposals());
  });
});
