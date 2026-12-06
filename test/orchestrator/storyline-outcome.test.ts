import type { StorylineSnapshot } from '../../srv/orchestrator/storyline-outcome';
import { checkStorylineOutcome } from '../../srv/orchestrator/storyline-outcome';

/**
 * The storyline outcome of F-05 AC-6 (F-10 spec, "Storyline outcome"): the check a recording run must pass before its
 * responses are kept (AC-22, AC-23). Pure function, tested without CAP and without mocks (TEST-06).
 */

const RECEIPTS: { receipt: string; amount: string }[] = [
  { receipt: '4500001001', amount: '25000.00' },
  { receipt: '4500001002', amount: '4800.00' },
  { receipt: '4500001003', amount: '7350.00' },
  { receipt: '4500001004', amount: '9900.00' },
  { receipt: '4500001005', amount: '12750.00' },
  { receipt: '4500001006', amount: '3260.00' },
  { receipt: '4500001007', amount: '18600.00' },
];

/** The snapshot of F-05 AC-6, freshly built for each test. */
function storyline(): StorylineSnapshot {
  return {
    stepStatuses: ['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'],
    postedDocuments: RECEIPTS.map((row, i) => ({
      documentNumber: `010000000${i + 1}`,
      receipt: row.receipt,
      amount: row.amount,
      postedBy: 'AGENT_ACCR_01',
    })),
    proposals: [{ status: 'PENDING', amount: '48200.00', reasonCode: 'OVER_LIMIT', isAnomaly: true }],
    postingsAuto: 7,
    blockersNow: 6,
    runStatus: 'WAITING_FOR_DECISION',
  };
}

describe('checkStorylineOutcome (F-05 AC-6 as the F-10 storyline outcome)', () => {
  it('finds no deviation in the storyline outcome (F-10 AC-23)', () => {
    expect(checkStorylineOutcome(storyline())).toEqual([]);
  });

  it('finds one deviation when step 2 ended FAILED (F-10 AC-22, R7)', () => {
    const snapshot = storyline();
    snapshot.stepStatuses = ['DONE', 'FAILED', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when step 3 has started (F-10 AC-22)', () => {
    const snapshot = storyline();
    snapshot.stepStatuses = ['DONE', 'NEEDS_DECISION', 'IN_PROGRESS', 'NOT_STARTED', 'NOT_STARTED'];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when postingsAuto is 6 instead of 7 (F-10 AC-22, R13)', () => {
    const snapshot = storyline();
    snapshot.postingsAuto = 6;
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when blockersNow is 5 instead of 6 (F-10 AC-22, R13)', () => {
    const snapshot = storyline();
    snapshot.blockersNow = 5;
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when the run is RUNNING instead of WAITING_FOR_DECISION (F-10 AC-22)', () => {
    const snapshot = storyline();
    snapshot.runStatus = 'RUNNING';
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when the OVER_LIMIT proposal of 48,200.00 EUR is missing (F-10 AC-22, R1)', () => {
    const snapshot = storyline();
    snapshot.proposals = [];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when the proposal holds another amount than 48,200.00 EUR (F-10 AC-22, R4)', () => {
    const snapshot = storyline();
    snapshot.proposals = [{ status: 'PENDING', amount: '48000.00', reasonCode: 'OVER_LIMIT', isAnomaly: true }];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when the proposal is not flagged as anomaly (F-10 AC-22, R13)', () => {
    const snapshot = storyline();
    snapshot.proposals = [{ status: 'PENDING', amount: '48200.00', reasonCode: 'OVER_LIMIT', isAnomaly: false }];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when a second proposal is pending (F-10 AC-22, R1)', () => {
    const snapshot = storyline();
    snapshot.proposals = [...snapshot.proposals, { status: 'PENDING', amount: '25000.00', reasonCode: 'OVER_LIMIT', isAnomaly: false }];
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when document 0100000007 was not posted (F-10 AC-22)', () => {
    const snapshot = storyline();
    snapshot.postedDocuments = snapshot.postedDocuments.slice(0, 6);
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when receipt 4500001001 was posted with another amount than 25,000.00 EUR (F-10 AC-22, R4)', () => {
    const snapshot = storyline();
    snapshot.postedDocuments = snapshot.postedDocuments.map((row) => (row.receipt === '4500001001' ? { ...row, amount: '24000.00' } : row));
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds one deviation when a document was posted by another user than AGENT_ACCR_01 (F-10 AC-22, R9)', () => {
    const snapshot = storyline();
    snapshot.postedDocuments = snapshot.postedDocuments.map((row) =>
      row.documentNumber === '0100000003' ? { ...row, postedBy: 'controller' } : row,
    );
    expect(checkStorylineOutcome(snapshot)).toHaveLength(1);
  });

  it('finds two deviations when two values differ (F-10 AC-22)', () => {
    const snapshot = storyline();
    snapshot.postingsAuto = 6;
    snapshot.runStatus = 'FAILED';
    expect(checkStorylineOutcome(snapshot)).toHaveLength(2);
  });

  it('gives the same result for the same snapshot twice (F-10 AC-23)', () => {
    const first = storyline();
    const second = storyline();
    first.blockersNow = 4;
    second.blockersNow = 4;
    expect(checkStorylineOutcome(first)).toEqual(checkStorylineOutcome(second));
  });
});
