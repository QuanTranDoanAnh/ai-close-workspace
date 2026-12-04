import type { AccrualHistoryEntry } from '../../srv/ports/ledger.port';
import type { PostingLine } from '../../srv/policy/posting-rules';
import { anomaly, blockersDelta, effectOnResult, parseAccountRanges } from '../../srv/impact/impact-calculator';
import { seedRows, seedSetting } from '../fixtures/seed-files';

/** The seeded accrual history, as the ledger port returns it. */
const HISTORY: AccrualHistoryEntry[] = seedRows('sim-AccrualHistoryEntries.csv').map((row) => ({
  companyCode: row.companyCode ?? '',
  fiscalPeriod: row.fiscalPeriod ?? '',
  supplier: row.supplier ?? '',
  amount: row.amount ?? '',
  currency: row.currency ?? '',
}));

function historyOf(supplier: string): AccrualHistoryEntry[] {
  return HISTORY.filter((entry) => entry.supplier === supplier && entry.companyCode === '1010');
}

function entry(fiscalPeriod: string, amount: string): AccrualHistoryEntry {
  return { companyCode: '1010', fiscalPeriod, supplier: 'DS99', amount, currency: 'EUR' };
}

/** The P&L ranges of the setting PNL_ACCOUNT_RANGES (40000000-89999999), as the parser reads them. */
const PNL_RANGES = ((): [string, string][] => {
  const parsed = parseAccountRanges('40000000-89999999');
  if (!parsed.ok) {
    throw new Error('40000000-89999999 does not parse');
  }
  return parsed.ranges;
})();

const ACCRUAL_48200: PostingLine[] = [
  { glAccount: '51000000', debit: '48200.00', credit: '0.00' },
  { glAccount: '21900000', debit: '0.00', credit: '48200.00' },
];

describe('parseAccountRanges', () => {
  it('reads 40000000-89999999 as one inclusive range (F-04 AC-30, R13)', () => {
    expect(parseAccountRanges('40000000-89999999')).toEqual({ ok: true, ranges: [['40000000', '89999999']] });
  });

  it('reads the seeded setting PNL_ACCOUNT_RANGES (F-04 AC-16, R13)', () => {
    expect(parseAccountRanges(seedSetting('PNL_ACCOUNT_RANGES'))).toEqual({ ok: true, ranges: [['40000000', '89999999']] });
  });

  it('reads comma-separated ranges (F-04 AC-30, R13)', () => {
    expect(parseAccountRanges('40000000-49999999,60000000-69999999')).toEqual({
      ok: true,
      ranges: [
        ['40000000', '49999999'],
        ['60000000', '69999999'],
      ],
    });
  });

  it.each([[''], ['abc'], [undefined], [null]])('refuses the ranges %p (F-04 AC-30, R13)', (value) => {
    const result = parseAccountRanges(value);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.text.key).toBe('setting.pnlAccountRangesInvalid');
  });
});

describe('effectOnResult', () => {
  it('gives -48200.00 for the 48,200.00 accrual on 51000000 against 21900000 (F-04 AC-16, R13)', () => {
    expect(effectOnResult(ACCRUAL_48200, PNL_RANGES)).toBe('-48200.00');
  });

  it('gives 0.00 for an entry with only balance-sheet lines 21900000 and 12100000 (F-04 AC-30, R13)', () => {
    const lines: PostingLine[] = [
      { glAccount: '21900000', debit: '6480.00', credit: '0.00' },
      { glAccount: '12100000', debit: '0.00', credit: '6480.00' },
    ];
    expect(effectOnResult(lines, PNL_RANGES)).toBe('0.00');
  });

  it('counts a credit on a P&L account as a positive effect (F-04 AC-30, R13)', () => {
    const lines: PostingLine[] = [
      { glAccount: '21900000', debit: '3150.00', credit: '0.00' },
      { glAccount: '41000000', debit: '0.00', credit: '3150.00' },
    ];
    expect(effectOnResult(lines, PNL_RANGES)).toBe('3150.00');
  });

  it('includes both ends of a range and excludes the accounts just outside (F-04 AC-30, R13)', () => {
    const lines: PostingLine[] = [
      { glAccount: '40000000', debit: '1.00', credit: '0.00' },
      { glAccount: '89999999', debit: '2.00', credit: '0.00' },
      { glAccount: '39999999', debit: '4.00', credit: '0.00' },
      { glAccount: '90000000', debit: '0.00', credit: '7.00' },
    ];
    expect(effectOnResult(lines, PNL_RANGES)).toBe('-3.00');
  });

  it('gives identical results when the 48,200.00 effect is computed twice (F-04 AC-4, R13)', () => {
    expect(effectOnResult(ACCRUAL_48200, PNL_RANGES)).toStrictEqual(effectOnResult(ACCRUAL_48200, PNL_RANGES));
  });
});

describe('anomaly', () => {
  it('does not flag 32,200.00 EUR against DS08 (15,300.00, 16,100.00, 16,900.00), exactly twice the mean (F-04 AC-28, R13)', () => {
    expect(anomaly('32200.00', historyOf('DS08'))).toEqual({ isAnomaly: false, referenceAverage: '16100.00' });
  });

  it('flags 32,200.01 EUR against DS08, one cent above twice the mean (F-04 AC-28, R13)', () => {
    expect(anomaly('32200.01', historyOf('DS08'))).toEqual({ isAnomaly: true, referenceAverage: '16100.00' });
  });

  it('flags 48,200.00 EUR against DS08 with reference average 16100.00 (F-04 AC-28, AC-16, R13)', () => {
    expect(anomaly('48200.00', historyOf('DS08'))).toEqual({ isAnomaly: true, referenceAverage: '16100.00' });
  });

  it('flags none of the other seven seeded receipts against their own supplier history (F-04 AC-28, R13)', () => {
    const receipts = seedRows('sim-Receipts.csv').filter((row) => row.supplier !== 'DS08');
    const flagged = receipts.filter((row) => anomaly(row.amount ?? '', historyOf(row.supplier ?? '')).isAnomaly).map((row) => row.supplier);
    expect(receipts).toHaveLength(7);
    expect(flagged).toEqual([]);
  });

  it('gives DS01 the reference average 24733.33, rounding 24,733.333... down (F-04 AC-28, R13)', () => {
    expect(anomaly('25000.00', historyOf('DS01')).referenceAverage).toBe('24733.33');
  });

  it('rounds the reference average half up to cents (F-04 AC-28, R13)', () => {
    const history = [entry('07/2026', '100.00'), entry('08/2026', '100.00'), entry('09/2026', '100.02')];
    expect(anomaly('10.00', history).referenceAverage).toBe('100.01');
  });

  it('compares with the exact mean, not the rounded average (F-04 AC-28, R13)', () => {
    // exact mean 100.00666..., twice 200.0133...; the rounded average 100.01 would give 200.02 and not flag
    const history = [entry('07/2026', '100.00'), entry('08/2026', '100.00'), entry('09/2026', '100.02')];
    expect(anomaly('200.02', history).isAnomaly).toBe(true);
  });

  it('does not flag and gives no reference average with only two monthly amounts (F-04 AC-29, R13)', () => {
    const history = [entry('08/2026', '16100.00'), entry('09/2026', '16900.00')];
    expect(anomaly('48200.00', history)).toEqual({ isAnomaly: false, referenceAverage: null });
  });

  it('does not flag and gives no reference average without any history (F-04 AC-29, R13)', () => {
    expect(anomaly('48200.00', [])).toEqual({ isAnomaly: false, referenceAverage: null });
  });

  it('gives identical results when the 48,200.00 anomaly is computed twice (F-04 AC-4, R13)', () => {
    expect(anomaly('48200.00', historyOf('DS08'))).toStrictEqual(anomaly('48200.00', historyOf('DS08')));
  });
});

describe('blockersDelta', () => {
  it('is -1: approving removes the pending proposal from the blockers (F-04 AC-16, R13)', () => {
    expect(blockersDelta()).toBe(-1);
  });
});
