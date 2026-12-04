import type { OpenItem } from '../../srv/ports/ledger.port';
import type { BankLineInput } from '../../srv/policy/clearing-rules';
import { decideClearing } from '../../srv/policy/clearing-rules';
import type { SeedRow } from '../fixtures/seed-files';
import { renderText, seedRows } from '../fixtures/seed-files';

function toOpenItem(row: SeedRow): OpenItem {
  const get = (name: string): string => row[name] ?? '';
  return {
    id: get('ID'),
    companyCode: get('companyCode'),
    fiscalPeriod: get('fiscalPeriod'),
    documentNumber: get('documentNumber'),
    postingDate: get('postingDate'),
    dueDate: get('dueDate'),
    accountType: get('accountType') === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER',
    businessPartner: get('businessPartner'),
    businessPartnerName: get('businessPartnerName'),
    partnerCompanyCode: get('partnerCompanyCode') === '' ? null : get('partnerCompanyCode'),
    reference: get('reference'),
    glAccount: get('glAccount'),
    amount: get('amount'),
    currency: get('currency'),
  };
}

const OPEN_ITEMS = seedRows('sim-OpenItems.csv').map(toOpenItem);

function openItem(documentNumber: string): OpenItem {
  const item = OPEN_ITEMS.find((candidate) => candidate.documentNumber === documentNumber);
  if (!item) {
    throw new Error(`Open item ${documentNumber} is not seeded`);
  }
  return item;
}

/** The seeded bank line TRF-77310 (DC03, 6,480.00 EUR). */
function bankLine(amount?: string): BankLineInput {
  const row = seedRows('sim-BankLines.csv').find((line) => line.reference === 'TRF-77310');
  if (!row) {
    throw new Error('Bank line TRF-77310 is not seeded');
  }
  return {
    reference: row.reference ?? '',
    businessPartner: row.businessPartner ?? '',
    amount: amount ?? row.amount ?? '',
    currency: row.currency ?? '',
    valueDate: row.valueDate ?? '',
  };
}

/** A second uncleared DC03 item of 6,480.00 EUR, as AC-12 inserts it. */
const SECOND_DC03_ITEM: OpenItem = {
  ...openItem('9000000931'),
  id: 'second-dc03-item',
  documentNumber: '9000001099',
  reference: 'INV-90099',
};

describe('decideClearing', () => {
  it('clears 9000000931 automatically for TRF-77310, the one DC03 item of 6,480.00 EUR (F-04 AC-11, R10)', () => {
    const result = decideClearing(bankLine(), [openItem('9000000931')]);
    expect(result).toEqual({ outcome: 'AUTO_CLEAR', openItem: openItem('9000000931') });
  });

  it('clears 9000000931 and leaves 9000001032 (2,210.00) when both DC03 items are offered (F-04 AC-11, R10)', () => {
    const result = decideClearing(bankLine(), [openItem('9000000931'), openItem('9000001032')]);
    expect(result.outcome).toBe('AUTO_CLEAR');
    if (result.outcome !== 'AUTO_CLEAR') {
      return;
    }
    expect(result.openItem.documentNumber).toBe('9000000931');
  });

  it('holds with NO_UNIQUE_MATCH when two DC03 items of 6,480.00 EUR match (F-04 AC-12, R10)', () => {
    const result = decideClearing(bankLine(), [openItem('9000000931'), SECOND_DC03_ITEM]);
    expect(result.outcome).toBe('HOLD_FOR_APPROVAL');
    if (result.outcome !== 'HOLD_FOR_APPROVAL') {
      return;
    }
    expect(result.reasonCode).toBe('NO_UNIQUE_MATCH');
  });

  it('names R10, the bank reference and the two candidates in the reason text of a double match (F-04 AC-12, R10, R5)', () => {
    const result = decideClearing(bankLine(), [openItem('9000000931'), SECOND_DC03_ITEM]);
    if (result.outcome !== 'HOLD_FOR_APPROVAL') {
      throw new Error('expected a hold');
    }
    expect(result.text.key).toBe('reason.noUniqueMatch');
    expect(result.text.args).toEqual(expect.arrayContaining(['TRF-77310', '2']));
    const text = renderText(result.text);
    expect(text).toContain('R10');
    expect(text).toContain('TRF-77310');
  });

  it('holds with NO_UNIQUE_MATCH when there is no candidate at all (F-04 AC-13, R10)', () => {
    const result = decideClearing(bankLine(), []);
    expect(result.outcome === 'HOLD_FOR_APPROVAL' && result.reasonCode).toBe('NO_UNIQUE_MATCH');
  });

  it('holds a DC03 bank line of 6,480.01 EUR with NO_UNIQUE_MATCH, because no amount matches (F-04 AC-13, R10)', () => {
    const result = decideClearing(bankLine('6480.01'), [openItem('9000000931'), openItem('9000001032')]);
    expect(result.outcome === 'HOLD_FOR_APPROVAL' && result.reasonCode).toBe('NO_UNIQUE_MATCH');
  });

  it('holds with NO_UNIQUE_MATCH when the only item of the amount belongs to another business partner (F-04 AC-13, R10)', () => {
    const otherPartner: OpenItem = { ...openItem('9000000931'), businessPartner: 'DC04', businessPartnerName: 'Demo Customer 04' };
    const result = decideClearing(bankLine(), [otherPartner]);
    expect(result.outcome === 'HOLD_FOR_APPROVAL' && result.reasonCode).toBe('NO_UNIQUE_MATCH');
  });

  it('names R10 in the reason text of a hold without a candidate (F-04 AC-13, R10, R5)', () => {
    const result = decideClearing(bankLine('6480.01'), [openItem('9000000931')]);
    if (result.outcome !== 'HOLD_FOR_APPROVAL') {
      throw new Error('expected a hold');
    }
    expect(result.text.key).toBe('reason.noUniqueMatch');
    expect(renderText(result.text)).toContain('R10');
  });

  it('gives identical results when the same clearing is decided twice (F-04 AC-4, R10)', () => {
    const candidates = [openItem('9000000931'), openItem('9000001032')];
    expect(decideClearing(bankLine(), candidates)).toStrictEqual(decideClearing(bankLine(), candidates));
  });
});
