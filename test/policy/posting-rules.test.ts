import type { PostingLine } from '../../srv/policy/posting-rules';
import { affectedCompanyCodes, decidePosting, parseAutoPostLimit } from '../../srv/policy/posting-rules';
import { renderText, seedRows, seedSetting } from '../fixtures/seed-files';

/** Two-line accrual of a receipt: debit the expense account, credit the accrual account (as the receipts seed gives them). */
function accrualLines(amount: string, glAccount = '51000000', offsetAccount = '21900000'): PostingLine[] {
  return [
    { glAccount, debit: amount, credit: '0.00' },
    { glAccount: offsetAccount, debit: '0.00', credit: amount },
  ];
}

/** Balanced intercompany correction in 1010 whose lines carry partner company code 1710 (open question 5). */
function intercompanyLines(amount: string): PostingLine[] {
  return [
    { glAccount: '21100000', debit: amount, credit: '0.00', partnerCompanyCode: '1710' },
    { glAccount: '14100000', debit: '0.00', credit: amount, partnerCompanyCode: '1710' },
  ];
}

/** The seeded limit (25000.00) in cents, read through the parser as the orchestrator does. */
function seededLimitCents(): number {
  const parsed = parseAutoPostLimit(seedSetting('AUTO_POST_LIMIT'));
  if (!parsed.ok) {
    throw new Error('The seeded AUTO_POST_LIMIT does not parse');
  }
  return parsed.cents;
}

function decide(lines: PostingLine[], limitCents = seededLimitCents(), currency = 'EUR') {
  return decidePosting({ companyCode: '1010', currency, lines, limitCents });
}

describe('parseAutoPostLimit', () => {
  it('reads the seeded limit 25000.00 as 2,500,000 cents (F-04 AC-5, R1)', () => {
    expect(parseAutoPostLimit(seedSetting('AUTO_POST_LIMIT'))).toEqual({ ok: true, cents: 2500000 });
  });

  it('reads 50000.00 as 5,000,000 cents (F-04 AC-7, R1)', () => {
    expect(parseAutoPostLimit('50000.00')).toEqual({ ok: true, cents: 5000000 });
  });

  it.each([[undefined], [null], [''], ['abc'], ['-1.00'], ['-5.00']])(
    'refuses the limit %p with a text naming the setting (F-04 AC-8, R1)',
    (value) => {
      const result = parseAutoPostLimit(value);
      expect(result.ok).toBe(false);
      if (result.ok) {
        return;
      }
      expect(result.text.key).toBe('setting.autoPostLimitInvalid');
      expect(renderText(result.text)).toContain('AUTO_POST_LIMIT');
    },
  );
});

describe('affectedCompanyCodes', () => {
  it('lists the own and the partner company code, sorted and distinct (F-04 AC-9, R2)', () => {
    expect(affectedCompanyCodes('1010', intercompanyLines('3150.00'))).toEqual(['1010', '1710']);
  });

  it('lists only the own company code for lines without a partner company code (F-04 AC-9, R2)', () => {
    expect(affectedCompanyCodes('1010', accrualLines('3150.00'))).toEqual(['1010']);
  });
});

describe('decidePosting', () => {
  it('posts 25,000.00 EUR automatically, at the limit (F-04 AC-5, R1)', () => {
    expect(decide(accrualLines('25000.00'))).toEqual({ ok: true, decision: { outcome: 'AUTO_POST' } });
  });

  it('holds 25,000.01 EUR with OVER_LIMIT, just above the limit (F-04 AC-6, R1)', () => {
    const result = decide(accrualLines('25000.01'));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.decision.outcome).toBe('HOLD_FOR_APPROVAL');
    if (result.decision.outcome !== 'HOLD_FOR_APPROVAL') {
      return;
    }
    expect(result.decision.reasonCode).toBe('OVER_LIMIT');
  });

  it('gives the OVER_LIMIT hold a reason text naming R1, the amount 25,000.01 and the limit 25,000.00 (F-04 AC-6, R1, R5)', () => {
    const result = decide(accrualLines('25000.01'));
    if (!result.ok || result.decision.outcome !== 'HOLD_FOR_APPROVAL') {
      throw new Error('expected a hold');
    }
    expect(result.decision.text.key).toBe('reason.overLimit');
    expect(result.decision.text.args).toEqual(expect.arrayContaining(['25,000.01', '25,000.00']));
    const text = renderText(result.decision.text);
    expect(text).toContain('R1');
    expect(text).toContain('25,000.01');
    expect(text).toContain('25,000.00');
  });

  it('takes the amount as the sum of the debits across several lines (F-04 AC-6, R1)', () => {
    const lines: PostingLine[] = [
      { glAccount: '51000000', debit: '20000.00', credit: '0.00' },
      { glAccount: '51000000', debit: '5000.01', credit: '0.00' },
      { glAccount: '21900000', debit: '0.00', credit: '25000.01' },
    ];
    const result = decide(lines);
    expect(result.ok && result.decision.outcome).toBe('HOLD_FOR_APPROVAL');
  });

  it('holds the 48,200.00 EUR receipt 4500001008 against the seeded limit (F-04 AC-16, R1)', () => {
    const result = decide(accrualLines('48200.00'));
    expect(result.ok && result.decision.outcome === 'HOLD_FOR_APPROVAL' && result.decision.reasonCode).toBe('OVER_LIMIT');
  });

  it('posts 48,200.00 EUR automatically when the limit is 50000.00 (F-04 AC-7, R1)', () => {
    expect(decide(accrualLines('48200.00'), 5000000)).toEqual({ ok: true, decision: { outcome: 'AUTO_POST' } });
  });

  it('posts the seven seeded receipts at or below the limit and holds only 4500001008 (F-04 AC-16, R1)', () => {
    const receipts = seedRows('sim-Receipts.csv').filter((row) => row.companyCode === '1010' && row.fiscalPeriod === '10/2026');
    const held = receipts
      .filter((row) => {
        const result = decide(accrualLines(row.amount ?? '', row.glAccount, row.offsetAccount), seededLimitCents(), row.currency);
        return !(result.ok && result.decision.outcome === 'AUTO_POST');
      })
      .map((row) => row.purchaseOrder);
    expect(receipts).toHaveLength(8);
    expect(held).toEqual(['4500001008']);
  });

  it('refuses an entry in USD with a text naming the currency (F-04 AC-8)', () => {
    const result = decide(accrualLines('4800.00'), seededLimitCents(), 'USD');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.text.key).toBe('posting.currencyNotSupported');
    expect(renderText(result.text)).toContain('USD');
  });

  it('holds a 3,150.00 EUR intercompany correction touching 1010 and 1710 with SECOND_COMPANY_CODE, below the limit (F-04 AC-9, R2)', () => {
    const result = decide(intercompanyLines('3150.00'));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.decision.outcome).toBe('HOLD_FOR_APPROVAL');
    if (result.decision.outcome !== 'HOLD_FOR_APPROVAL') {
      return;
    }
    expect(result.decision.reasonCode).toBe('SECOND_COMPANY_CODE');
  });

  it('gives the SECOND_COMPANY_CODE hold a reason text naming R2 (F-04 AC-9, R2, R5)', () => {
    const result = decide(intercompanyLines('3150.00'));
    if (!result.ok || result.decision.outcome !== 'HOLD_FOR_APPROVAL') {
      throw new Error('expected a hold');
    }
    expect(result.decision.text.key).toBe('reason.secondCompanyCode');
    expect(renderText(result.decision.text)).toContain('R2');
  });

  it('posts 3,150.00 EUR automatically when the lines touch only 1010 (F-04 AC-9, R2)', () => {
    expect(decide(accrualLines('3150.00'))).toEqual({ ok: true, decision: { outcome: 'AUTO_POST' } });
  });

  it('holds 30,000.00 EUR touching 1010 and 1710 with SECOND_COMPANY_CODE (F-04 AC-10, R1, R2)', () => {
    const result = decide(intercompanyLines('30000.00'));
    expect(result.ok && result.decision.outcome === 'HOLD_FOR_APPROVAL' && result.decision.reasonCode).toBe('SECOND_COMPANY_CODE');
  });

  it('names both R1 and R2 in the reason text when both hold (F-04 AC-10, R1, R2, R5)', () => {
    const result = decide(intercompanyLines('30000.00'));
    if (!result.ok || result.decision.outcome !== 'HOLD_FOR_APPROVAL') {
      throw new Error('expected a hold');
    }
    expect(result.decision.text.key).toBe('reason.overLimitAndSecondCompanyCode');
    const text = renderText(result.decision.text);
    expect(text).toContain('R1');
    expect(text).toContain('R2');
  });

  it('gives identical results field by field when the 48,200.00 decision is evaluated twice (F-04 AC-4, R1)', () => {
    expect(decide(accrualLines('48200.00'))).toStrictEqual(decide(accrualLines('48200.00')));
  });
});
