import fs from 'node:fs';
import path from 'node:path';
import cds from '@sap/cds';
import { bindPorts } from '../../../srv/adapters/index';
import type { LedgerPort, OpenItem, Receipt } from '../../../srv/ports/ledger.port';
import { ROOT } from '../../helpers/model';
import type { Row } from '../../helpers/seed';
import { cents, parseCsv } from '../../helpers/seed';
import { simSnapshot } from '../../helpers/sim-snapshot';

cds.test(ROOT);

const PERIOD = '10/2026';
const OPEN_ITEM_KEYS = [
  'accountType',
  'amount',
  'businessPartner',
  'businessPartnerName',
  'companyCode',
  'currency',
  'documentNumber',
  'dueDate',
  'fiscalPeriod',
  'glAccount',
  'id',
  'partnerCompanyCode',
  'postingDate',
  'reference',
];

/** The seed row of sim.Receipts with the given amount. */
function seedReceipt(amount: string): Row {
  const { rows } = parseCsv(fs.readFileSync(path.join(ROOT, 'db', 'data', 'sim-Receipts.csv'), 'utf8'));
  const row = rows.find((candidate) => candidate.amount === amount);
  if (!row) {
    throw new Error(`No seeded receipt of ${amount}`);
  }
  return row;
}

/** Reduces open items to document number and amount, sorted by document number. */
function documents(items: OpenItem[]): { documentNumber: string; amount: string }[] {
  return items
    .map((item) => ({ documentNumber: item.documentNumber, amount: item.amount }))
    .sort((a, b) => a.documentNumber.localeCompare(b.documentNumber));
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('SimLedgerAdapter (LedgerPort, simulated)', () => {
  let ledger: LedgerPort;
  let before: Record<string, Row[]>;

  beforeAll(async () => {
    before = await simSnapshot();
    ledger = bindPorts('SIMULATED').ledger;
  });

  describe('reads', () => {
    describe('listUninvoicedReceipts without since', () => {
      let receipts: Receipt[];

      beforeAll(async () => {
        receipts = await ledger.listUninvoicedReceipts('1010', PERIOD);
      });

      it('lists 8 receipts for 1010 in 10/2026 (F-03 AC-9)', () => {
        expect(receipts).toHaveLength(8);
      });

      it('returns every receipt in EUR (F-03 AC-9)', () => {
        expect(receipts.filter((receipt) => receipt.currency !== 'EUR')).toEqual([]);
      });

      it('returns the eight seeded amounts as exact decimal strings (F-03 AC-9, R4)', () => {
        expect(receipts.map((receipt) => receipt.amount).sort()).toEqual(
          ['25000.00', '4800.00', '7350.00', '9900.00', '12750.00', '3260.00', '18600.00', '48200.00'].sort(),
        );
      });

      it('passes the 48,200.00 receipt of DS08 through unchanged from the seed (F-03 AC-9, R4)', () => {
        const seed = seedReceipt('48200.00');
        const receipt = receipts.find((candidate) => candidate.amount === '48200.00');
        expect(receipt).toMatchObject({
          id: seed.ID,
          companyCode: seed.companyCode,
          fiscalPeriod: seed.fiscalPeriod,
          supplier: 'DS08',
          supplierName: seed.supplierName,
          description: seed.description,
          purchaseOrder: '4500001008',
          materialDocument: '5000002008',
          postingDate: '2026-10-09',
          glAccount: '51000000',
          offsetAccount: '21900000',
          amount: '48200.00',
          currency: 'EUR',
        });
      });
    });

    describe('listAccrualHistory', () => {
      it('returns the three months before 10/2026 for DS08 in ascending order with the raw amounts (F-03 AC-11, R13)', async () => {
        const history = await ledger.listAccrualHistory('1010', 'DS08', PERIOD, 3);
        expect(history.map((entry) => [entry.fiscalPeriod, entry.amount, entry.currency])).toEqual([
          ['07/2026', '15300.00', 'EUR'],
          ['08/2026', '16100.00', 'EUR'],
          ['09/2026', '16900.00', 'EUR'],
        ]);
      });

      it('returns no average or other computed figure (F-03 AC-11, R13)', async () => {
        const history = await ledger.listAccrualHistory('1010', 'DS08', PERIOD, 3);
        expect(history).toHaveLength(3);
        for (const entry of history) {
          expect(Object.keys(entry).sort()).toEqual(['amount', 'companyCode', 'currency', 'fiscalPeriod', 'supplier']);
        }
      });
    });

    describe('listIntercompanyItems', () => {
      it('returns the three uncleared intercompany items of 1010 and 1710 with the seeded values (F-03 AC-12, R4)', async () => {
        const items = await ledger.listIntercompanyItems('1010', '1710', PERIOD);
        const reduced = items
          .map((item) => ({
            documentNumber: item.documentNumber,
            companyCode: item.companyCode,
            accountType: item.accountType,
            amount: item.amount,
            reference: item.reference,
          }))
          .sort((a, b) => a.documentNumber.localeCompare(b.documentNumber));
        expect(reduced).toEqual([
          { documentNumber: '5100001001', companyCode: '1710', accountType: 'SUPPLIER', amount: '8400.00', reference: 'IC-2026-1001' },
          { documentNumber: '9000001001', companyCode: '1010', accountType: 'CUSTOMER', amount: '8400.00', reference: 'IC-2026-1001' },
          { documentNumber: '9000001002', companyCode: '1010', accountType: 'CUSTOMER', amount: '3150.00', reference: 'IC-2026-1002' },
        ]);
      });

      it('computes no difference: every item carries only the open item elements (F-03 AC-12)', async () => {
        const items = await ledger.listIntercompanyItems('1010', '1710', PERIOD);
        expect(items).toHaveLength(3);
        for (const item of items) {
          expect(Object.keys(item).sort()).toEqual(OPEN_ITEM_KEYS);
        }
      });
    });

    describe('listOpenItems', () => {
      it('returns both uncleared customer items of DC03, including the one of 09/2026 (F-03 AC-13)', async () => {
        const items = await ledger.listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' });
        expect(documents(items)).toEqual([
          { documentNumber: '9000000931', amount: '6480.00' },
          { documentNumber: '9000001032', amount: '2210.00' },
        ]);
      });

      it('returns item 9000000931 with reference INV-90031 of period 09/2026 in EUR (F-03 AC-13)', async () => {
        const items = await ledger.listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' });
        expect(items.find((item) => item.documentNumber === '9000000931')).toMatchObject({
          reference: 'INV-90031',
          fiscalPeriod: '09/2026',
          currency: 'EUR',
        });
      });

      it('returns exactly one candidate for DC03 and 6,480.00 (F-03 AC-14, R10)', async () => {
        const items = await ledger.listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03', amount: '6480.00' });
        expect(documents(items)).toEqual([{ documentNumber: '9000000931', amount: '6480.00' }]);
        expect(cents(items[0]?.amount)).toBe(648000);
      });

      it('returns no item for amount 6,480.00 and the bank reference TRF-77310 (F-03 AC-14, R10)', async () => {
        await expect(ledger.listOpenItems('1010', 'CUSTOMER', { amount: '6480.00', reference: 'TRF-77310' })).resolves.toEqual([]);
      });
    });

    it('changes no row of the sim tables while reading (F-03 AC-16)', async () => {
      expect(await simSnapshot()).toEqual(before);
    });
  });

  describe('reads with since', () => {
    let since: string;

    beforeAll(async () => {
      await pause(20);
      since = new Date().toISOString();
      await pause(20);
    });

    it('returns no receipt created after a timestamp taken after the seed was loaded (F-03 AC-10)', async () => {
      await expect(ledger.listUninvoicedReceipts('1010', PERIOD, since)).resolves.toEqual([]);
    });

    it('returns exactly the receipt of 12,400.00 EUR inserted after since (F-03 AC-10)', async () => {
      await cds.run(
        cds.ql.INSERT.into('sim.Receipts').entries({
          ID: cds.utils.uuid(),
          companyCode: '1010',
          fiscalPeriod: PERIOD,
          purchaseOrder: '4500001009',
          materialDocument: '5000002009',
          postingDate: '2026-10-30',
          supplier: 'DS09',
          supplierName: 'Demo Supplier 09',
          description: 'Freight',
          glAccount: '51000000',
          offsetAccount: '21900000',
          amount: '12400.00',
          currency: 'EUR',
        }),
      );
      const receipts = await ledger.listUninvoicedReceipts('1010', PERIOD, since);
      expect(receipts.map((receipt) => [receipt.amount, receipt.currency])).toEqual([['12400.00', 'EUR']]);
    });

    it('returns 9 receipts without since after the insert (F-03 AC-10)', async () => {
      await expect(ledger.listUninvoicedReceipts('1010', PERIOD)).resolves.toHaveLength(9);
    });

    it('fails on a malformed since instead of returning a result (F-03 AC-10, R7)', async () => {
      await expect(ledger.listUninvoicedReceipts('1010', PERIOD, 'yesterday')).rejects.toThrow(/^LedgerPort:/);
    });
  });
});
