/**
 * The storyline outcome of F-05 AC-6 (F-10 spec, "Storyline outcome"; AC-22, AC-23): the check a recording run must
 * pass before its responses are kept. Pure: the same snapshot always gives the same deviations (F-10 decision 5).
 */

/** What a run looks like after steps 1 and 2 have ended. Amounts are two-decimal strings (R4). */
export interface StorylineSnapshot {
  stepStatuses: string[];
  postedDocuments: { documentNumber: string; receipt: string; amount: string; postedBy: string }[];
  proposals: { status: string; amount: string; reasonCode: string; isAnomaly: boolean }[];
  postingsAuto: number;
  blockersNow: number;
  runStatus: string;
}

/** One value of the snapshot that differs from the storyline outcome. */
export interface StorylineDeviation {
  check: 'stepStatuses' | 'postedDocuments' | 'proposals' | 'postingsAuto' | 'blockersNow' | 'runStatus';
  expected: string;
  actual: string;
}

const ACCRUALS_USER = 'AGENT_ACCR_01';

/** Receipts 4500001001 to 4500001007 with the amounts of the seed, posted as documents 0100000001 to 0100000007. */
const POSTED_RECEIPTS: [receipt: string, amount: string][] = [
  ['4500001001', '25000.00'],
  ['4500001002', '4800.00'],
  ['4500001003', '7350.00'],
  ['4500001004', '9900.00'],
  ['4500001005', '12750.00'],
  ['4500001006', '3260.00'],
  ['4500001007', '18600.00'],
];

/** The storyline outcome (F-05 AC-6). */
const EXPECTED: StorylineSnapshot = {
  stepStatuses: ['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'],
  postedDocuments: POSTED_RECEIPTS.map(([receipt, amount], i) => ({
    documentNumber: `01000000${String(i + 1).padStart(2, '0')}`,
    receipt,
    amount,
    postedBy: ACCRUALS_USER,
  })),
  proposals: [{ status: 'PENDING', amount: '48200.00', reasonCode: 'OVER_LIMIT', isAnomaly: true }],
  postingsAuto: 7,
  blockersNow: 6,
  runStatus: 'WAITING_FOR_DECISION',
};

function byDocument(a: { documentNumber: string }, b: { documentNumber: string }): number {
  return a.documentNumber.localeCompare(b.documentNumber);
}

/** The value of one check as comparable text; posted documents in document order. */
function valueOf(snapshot: StorylineSnapshot, check: StorylineDeviation['check']): string {
  switch (check) {
    case 'postedDocuments':
      return JSON.stringify(
        [...snapshot.postedDocuments]
          .sort(byDocument)
          .map((row) => ({ documentNumber: row.documentNumber, receipt: row.receipt, amount: row.amount, postedBy: row.postedBy })),
      );
    case 'proposals':
      return JSON.stringify(
        snapshot.proposals.map((row) => ({ status: row.status, amount: row.amount, reasonCode: row.reasonCode, isAnomaly: row.isAnomaly })),
      );
    default:
      return JSON.stringify(snapshot[check]);
  }
}

const CHECKS: StorylineDeviation['check'][] = ['stepStatuses', 'postedDocuments', 'proposals', 'postingsAuto', 'blockersNow', 'runStatus'];

/** The deviations of a snapshot from the storyline outcome, one per differing value; empty when the outcome holds. */
export function checkStorylineOutcome(snapshot: StorylineSnapshot): StorylineDeviation[] {
  return CHECKS.flatMap((check) => {
    const expected = valueOf(EXPECTED, check);
    const actual = valueOf(snapshot, check);
    return expected === actual ? [] : [{ check, expected, actual }];
  });
}
