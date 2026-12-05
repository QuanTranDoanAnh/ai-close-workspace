import type { Receipt } from '../../srv/ports/ledger.port';
import type { PostingLine } from '../../srv/policy/posting-rules';
import { buildAccrualEntry, lastDayOfPeriod } from '../../srv/policy/accrual-entry';
import { seedRows } from '../fixtures/seed-files';

/** The seeded receipts of sim.Receipts in the port shape, values unchanged (R4). */
function seededReceipts(): Receipt[] {
  return seedRows('sim-Receipts.csv').map((row) => {
    const field = (name: string): string => row[name] ?? '';
    return {
      id: field('ID'),
      companyCode: field('companyCode'),
      fiscalPeriod: field('fiscalPeriod'),
      purchaseOrder: field('purchaseOrder'),
      materialDocument: field('materialDocument'),
      postingDate: field('postingDate'),
      supplier: field('supplier'),
      supplierName: field('supplierName'),
      description: field('description'),
      glAccount: field('glAccount'),
      offsetAccount: field('offsetAccount'),
      amount: field('amount'),
      currency: field('currency'),
      createdAt: '2026-10-01T08:00:00Z',
    };
  });
}

const RECEIPTS = seededReceipts();

describe('lastDayOfPeriod (decision 7)', () => {
  it.each([
    ['10/2026', '2026-10-31'],
    ['11/2026', '2026-11-30'],
    ['02/2028', '2028-02-29'],
  ])('gives the last day of period %s as %s (F-05 AC-23, R4)', (period, date) => {
    expect(lastDayOfPeriod(period)).toBe(date);
  });

  it('gives 2026-02-28 for 02/2026, a year without 29 February (F-05 AC-23, R4)', () => {
    expect(lastDayOfPeriod('02/2026')).toBe('2026-02-28');
  });

  it('gives 2026-12-31 for 12/2026, the last period of the year (F-05 AC-23, R4)', () => {
    expect(lastDayOfPeriod('12/2026')).toBe('2026-12-31');
  });

  it('refuses a period that is not MM/YYYY (F-05 AC-23, R4)', () => {
    expect(() => lastDayOfPeriod('2026-10')).toThrow();
  });
});

describe('buildAccrualEntry on the eight seeded receipts (decisions 1 and 7)', () => {
  it('reads the eight seeded receipts of 1010, 10/2026 (F-05 AC-24, R4)', () => {
    expect(RECEIPTS.map((receipt) => receipt.purchaseOrder)).toEqual([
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

  it.each(RECEIPTS.map((receipt) => [receipt.purchaseOrder, receipt] as const))(
    'debits 51000000 and credits 21900000 with the unchanged amount of receipt %s (F-05 AC-24, R4)',
    (_purchaseOrder, receipt) => {
      expect(buildAccrualEntry(receipt, '10/2026').lines).toEqual([
        { glAccount: '51000000', debit: receipt.amount, credit: '0.00' },
        { glAccount: '21900000', debit: '0.00', credit: receipt.amount },
      ]);
    },
  );

  it.each(RECEIPTS.map((receipt) => [receipt.purchaseOrder, receipt] as const))(
    'takes company code, reference, supplier, currency and sources of receipt %s unchanged (F-05 AC-24, R4)',
    (_purchaseOrder, receipt) => {
      expect(buildAccrualEntry(receipt, '10/2026')).toMatchObject({
        companyCode: '1010',
        reference: receipt.purchaseOrder,
        purchaseOrder: receipt.purchaseOrder,
        materialDocument: receipt.materialDocument,
        supplier: receipt.supplier,
        currency: 'EUR',
      });
    },
  );

  it.each(RECEIPTS.map((receipt) => [receipt.purchaseOrder, receipt] as const))(
    'dates receipt %s on 2026-10-31, the last day of the period, not on its receipt date (F-05 AC-23, R4)',
    (_purchaseOrder, receipt) => {
      expect(buildAccrualEntry(receipt, '10/2026').postingDate).toBe('2026-10-31');
    },
  );

  it('dates the entry by the given period: 11/2026 gives 2026-11-30 (F-05 AC-23, R4)', () => {
    const receipt = RECEIPTS[0];
    if (!receipt) {
      throw new Error('No seeded receipt');
    }
    expect(buildAccrualEntry(receipt, '11/2026').postingDate).toBe('2026-11-30');
  });

  it('keeps the amount 48200.00 of receipt 4500001008 above the limit unchanged (F-05 AC-24, R4)', () => {
    const receipt = RECEIPTS.find((row) => row.purchaseOrder === '4500001008');
    if (!receipt) {
      throw new Error('No seeded receipt 4500001008');
    }
    const amounts = buildAccrualEntry(receipt, '10/2026').lines.flatMap((line: PostingLine) => [line.debit, line.credit]);
    expect(amounts).toEqual(['48200.00', '0.00', '0.00', '48200.00']);
  });

  it('gives the same entry for the same receipt on repeated calls (F-05 AC-17, R6)', () => {
    const receipt = RECEIPTS[1];
    if (!receipt) {
      throw new Error('No seeded receipt');
    }
    expect(buildAccrualEntry(receipt, '10/2026')).toEqual(buildAccrualEntry(receipt, '10/2026'));
  });
});
