import cds from '@sap/cds';
import { bindPorts } from '../../../srv/adapters/index';
import type { ClearingRequest, JournalEntry, LedgerPort } from '../../../srv/ports/ledger.port';
import { ROOT } from '../../helpers/model';
import type { Row } from '../../helpers/seed';
import { cents, readRows } from '../../helpers/seed';
import { simSnapshot } from '../../helpers/sim-snapshot';

cds.test(ROOT);

const PERIOD = '10/2026';

/** The balanced accrual posting of AC-17 with the given idempotency key. */
function accrual(idempotencyKey: string, overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    companyCode: '1010',
    fiscalPeriod: PERIOD,
    postingDate: '2026-10-31',
    reference: '4500001001',
    currency: 'EUR',
    postedBy: 'AGENT_ACCR_01',
    idempotencyKey,
    lines: [
      { glAccount: '51000000', debit: '25000.00', credit: '0.00' },
      { glAccount: '21900000', debit: '0.00', credit: '25000.00' },
    ],
    ...overrides,
  };
}

/** A second balanced posting (4,800.00 EUR, reference 4500001002). */
function secondAccrual(idempotencyKey: string): JournalEntry {
  return accrual(idempotencyKey, {
    reference: '4500001002',
    lines: [
      { glAccount: '51000000', debit: '4800.00', credit: '0.00' },
      { glAccount: '21900000', debit: '0.00', credit: '4800.00' },
    ],
  });
}

/** The clearing of AC-20 with the given key and document number. */
function clearing(idempotencyKey: string, documentNumber = '9000000931', companyCode = '1010'): ClearingRequest {
  return { companyCode, documentNumber, bankReference: 'TRF-77310', clearedBy: 'AGENT_AR_01', idempotencyKey };
}

async function journalLines(where?: Record<string, unknown>): Promise<Row[]> {
  return readRows('sim.JournalEntries', where);
}

async function openItemsSnapshot(): Promise<Row[]> {
  return (await simSnapshot(['sim.OpenItems']))['sim.OpenItems'] ?? [];
}

describe('SimLedgerAdapter (LedgerPort, simulated) posting and clearing', () => {
  let ledger: LedgerPort;

  beforeAll(() => {
    ledger = bindPorts('SIMULATED').ledger;
  });

  describe('postJournalEntry', () => {
    it('starts from no journal entry for 10/2026 (F-03 AC-17)', async () => {
      expect(await journalLines({ fiscalPeriod: PERIOD })).toEqual([]);
    });

    it('returns document number 0100000001 for the first posting of 1010 (F-03 AC-17, R4)', async () => {
      await expect(ledger.postJournalEntry(accrual('K1'))).resolves.toBe('0100000001');
    });

    it('writes exactly two lines under 0100000001 with debits and credits of 25,000.00 each (F-03 AC-17, R4)', async () => {
      const lines = await journalLines({ documentNumber: '0100000001' });
      expect(lines).toHaveLength(2);
      expect(lines.reduce((sum, line) => sum + cents(line.debit), 0)).toBe(2500000);
      expect(lines.reduce((sum, line) => sum + cents(line.credit), 0)).toBe(2500000);
    });

    it('keeps accounts, company code, period, date, reference and currency unchanged (F-03 AC-17, R4)', async () => {
      const lines = await journalLines({ documentNumber: '0100000001' });
      const reduced = lines
        .map((line) => ({
          glAccount: line.glAccount,
          debit: cents(line.debit),
          credit: cents(line.credit),
          companyCode: line.companyCode,
          fiscalPeriod: line.fiscalPeriod,
          postingDate: line.postingDate,
          reference: line.reference,
          currency: line.currency,
        }))
        .sort((a, b) => String(a.glAccount).localeCompare(String(b.glAccount)));
      const common = { companyCode: '1010', fiscalPeriod: PERIOD, postingDate: '2026-10-31', reference: '4500001001', currency: 'EUR' };
      expect(reduced).toEqual([
        { glAccount: '21900000', debit: 0, credit: 2500000, ...common },
        { glAccount: '51000000', debit: 2500000, credit: 0, ...common },
      ]);
    });

    it('records the agent AGENT_ACCR_01 as poster on both lines (F-03 AC-17, R9)', async () => {
      const lines = await journalLines({ documentNumber: '0100000001' });
      expect(lines.map((line) => line.postedBy)).toEqual(['AGENT_ACCR_01', 'AGENT_ACCR_01']);
    });

    it('stores the idempotency key K1 on both lines (F-03 AC-17, R6)', async () => {
      const lines = await journalLines({ documentNumber: '0100000001' });
      expect(lines.map((line) => line.idempotencyKey)).toEqual(['K1', 'K1']);
    });

    it('returns the stored number 0100000001 when K1 is posted again (F-03 AC-18, R6)', async () => {
      await expect(ledger.postJournalEntry(accrual('K1'))).resolves.toBe('0100000001');
    });

    it('writes no line when K1 is posted again (F-03 AC-18, R6)', async () => {
      await ledger.postJournalEntry(accrual('K1'));
      expect(await journalLines({ documentNumber: '0100000001' })).toHaveLength(2);
      expect(await journalLines()).toHaveLength(2);
    });

    it('returns 0100000002 for a second entry with key K2 (F-03 AC-19)', async () => {
      await expect(ledger.postJournalEntry(secondAccrual('K2'))).resolves.toBe('0100000002');
    });

    it('returns the same numbers for the same calls after the journal is reset (F-03 AC-19)', async () => {
      await cds.run(cds.ql.DELETE.from('sim.JournalEntries'));
      const first = await ledger.postJournalEntry(accrual('K1'));
      const second = await ledger.postJournalEntry(secondAccrual('K2'));
      expect([first, second]).toEqual(['0100000001', '0100000002']);
    });

    it('rejects an entry whose debits 25,000.00 differ from its credits 24,000.00 (F-03 AC-21, R7)', async () => {
      const unbalanced = accrual('K-UNBALANCED', {
        lines: [
          { glAccount: '51000000', debit: '25000.00', credit: '0.00' },
          { glAccount: '21900000', debit: '0.00', credit: '24000.00' },
        ],
      });
      const countBefore = (await journalLines()).length;
      await expect(ledger.postJournalEntry(unbalanced)).rejects.toThrow(/^LedgerPort:/);
      expect(await journalLines()).toHaveLength(countBefore);
    });

    it('rejects an entry without lines (F-03 AC-21, R7)', async () => {
      const countBefore = (await journalLines()).length;
      await expect(ledger.postJournalEntry(accrual('K-EMPTY', { lines: [] }))).rejects.toThrow(/^LedgerPort:/);
      expect(await journalLines()).toHaveLength(countBefore);
    });

    it('consumes no document number for a rejected entry: the next posting gets 0100000003 (F-03 AC-21, R7)', async () => {
      await expect(ledger.postJournalEntry(accrual('K4', { reference: '4500001003' }))).resolves.toBe('0100000003');
    });

    it('numbers postings per company code: the first posting of 1710 gets 0100000001 (F-03 AC-19)', async () => {
      await expect(ledger.postJournalEntry(accrual('K-1710', { companyCode: '1710' }))).resolves.toBe('0100000001');
    });
  });

  describe('clearOpenItem', () => {
    let journalCountBefore: number;

    beforeAll(async () => {
      journalCountBefore = (await journalLines()).length;
    });

    it('returns clearing document number 1400000001 for item 9000000931 against TRF-77310 (F-03 AC-20, R6)', async () => {
      await expect(ledger.clearOpenItem(clearing('K3'))).resolves.toBe('1400000001');
    });

    it('returns the stored number 1400000001 when K3 is repeated (F-03 AC-20, R6)', async () => {
      await expect(ledger.clearOpenItem(clearing('K3'))).resolves.toBe('1400000001');
    });

    it('changes no open item when K3 is repeated (F-03 AC-20, R6)', async () => {
      const before = await openItemsSnapshot();
      await ledger.clearOpenItem(clearing('K3'));
      expect(await openItemsSnapshot()).toEqual(before);
    });

    it('lists only 9000001032 of 2,210.00 for DC03 after the clearing (F-03 AC-20)', async () => {
      const items = await ledger.listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' });
      expect(items.map((item) => [item.documentNumber, item.amount])).toEqual([['9000001032', '2210.00']]);
    });

    it('writes no journal line for a clearing (F-03 AC-20)', async () => {
      expect(await journalLines()).toHaveLength(journalCountBefore);
    });

    it('rejects clearing the already cleared item 9000000931 with a new key and names it (F-03 AC-22, R7)', async () => {
      const before = await openItemsSnapshot();
      await expect(ledger.clearOpenItem(clearing('K5'))).rejects.toThrow(/^LedgerPort:.*9000000931/);
      expect(await openItemsSnapshot()).toEqual(before);
    });

    it('rejects clearing the unknown document number 9999999999 and names it (F-03 AC-22, R7)', async () => {
      const before = await openItemsSnapshot();
      await expect(ledger.clearOpenItem(clearing('K6', '9999999999'))).rejects.toThrow(/^LedgerPort:.*9999999999/);
      expect(await openItemsSnapshot()).toEqual(before);
    });

    it('consumes no clearing number for a rejected clearing: the next clearing of 1010 gets 1400000002 (F-03 AC-22, R7)', async () => {
      await expect(ledger.clearOpenItem(clearing('K7', '9000001032'))).resolves.toBe('1400000002');
    });

    it('numbers clearings per company code: the first clearing of 1710 gets 1400000001 (F-03 AC-20)', async () => {
      await expect(ledger.clearOpenItem(clearing('K8', '5100001001', '1710'))).resolves.toBe('1400000001');
    });
  });
});
