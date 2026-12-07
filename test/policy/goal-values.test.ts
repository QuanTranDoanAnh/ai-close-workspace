import { extractGoalValues } from '../../srv/policy/goal-values';
import { CLOSE_PHRASINGS, GOAL_WITH_PERSONAL_DATA, STORYLINE_GOAL, TYPED_APPROVAL } from '../fixtures/classification-phrasings';

/**
 * INT-01 Q2 (a), R4: company code and period come from the typed text, read in code; a month without a year takes the
 * year of the default period. Values the text does not name stay undefined: defaults are applied by the start
 * decision, not here. Pure function, tested without mocks (TEST-06).
 */
const DEFAULT_PERIOD = '10/2026';

describe('extractGoalValues', () => {
  it('reads company code 1010 and period 10/2026 from the storyline goal (INT-01 AC-4, R4)', () => {
    expect(extractGoalValues(STORYLINE_GOAL, DEFAULT_PERIOD)).toEqual({ companyCode: '1010', fiscalPeriod: '10/2026' });
  });

  it('leaves the company code undefined when the goal names none (INT-01 AC-9, R4)', () => {
    expect(extractGoalValues('Close October and show me what is blocking', DEFAULT_PERIOD)).toEqual({
      companyCode: undefined,
      fiscalPeriod: '10/2026',
    });
  });

  it('leaves the period undefined when the goal names none (INT-01 AC-10, R4)', () => {
    expect(extractGoalValues('Close company code 1010 and show me what is blocking', DEFAULT_PERIOD)).toEqual({
      companyCode: '1010',
      fiscalPeriod: undefined,
    });
  });

  it('leaves both undefined for "Start the month-end close", although a default period is given (INT-01 AC-11, AC-14, R4)', () => {
    expect(extractGoalValues('Start the month-end close', DEFAULT_PERIOD)).toEqual({ companyCode: undefined, fiscalPeriod: undefined });
  });

  it('resolves a month without a year against the year of the default period (INT-01 Q2)', () => {
    expect(extractGoalValues('Close October for company code 1010', '10/2027').fiscalPeriod).toBe('10/2027');
  });

  it('resolves March without a year to 03/2026 with default period 10/2026 (INT-01 Q2)', () => {
    expect(extractGoalValues('Close March for company code 1010', DEFAULT_PERIOD).fiscalPeriod).toBe('03/2026');
  });

  it.each([
    ['Close period 10/2026 for company code 1010', '10/2026'],
    ['Close period 2026-10 for company code 1010', '10/2026'],
    ['Close October 2025 for company code 1010', '10/2025'],
    ['Close November 2026 for company code 1010', '11/2026'],
    ['Close the period 11/2026', '11/2026'],
  ])('reads the period of "%s" as %s (INT-01 Q2, R4)', (text, period) => {
    expect(extractGoalValues(text, DEFAULT_PERIOD).fiscalPeriod).toBe(period);
  });

  it('reads no period from a month number above 12 (INT-01 Q2, R4)', () => {
    expect(extractGoalValues('Close period 13/2026 for company code 1010', DEFAULT_PERIOD).fiscalPeriod).toBeUndefined();
  });

  it('reads company code 2000, which the controller may not close, as typed; the scope check refuses it later (INT-01 AC-15, Q3)', () => {
    expect(extractGoalValues('Close October for company code 2000', DEFAULT_PERIOD).companyCode).toBe('2000');
  });

  it('reads lower-case and upper-case goals alike (INT-01 Q2)', () => {
    expect([
      extractGoalValues('close october for company code 1010', DEFAULT_PERIOD),
      extractGoalValues('CLOSE OCTOBER FOR COMPANY CODE 1010', DEFAULT_PERIOD),
    ]).toEqual([
      { companyCode: '1010', fiscalPeriod: '10/2026' },
      { companyCode: '1010', fiscalPeriod: '10/2026' },
    ]);
  });

  it('takes no amount of a typed decision as company code or period (INT-01 AC-13, R4, R11)', () => {
    expect(extractGoalValues(TYPED_APPROVAL, DEFAULT_PERIOD)).toEqual({ companyCode: undefined, fiscalPeriod: undefined });
  });

  it('takes no digits of a typed phone number as company code or period (INT-01 AC-38, R4)', () => {
    expect(extractGoalValues(GOAL_WITH_PERSONAL_DATA, DEFAULT_PERIOD)).toEqual({ companyCode: '1010', fiscalPeriod: '10/2026' });
  });

  it('takes no number as company code unless it follows "company code" (INT-01 Q2, R4)', () => {
    expect(extractGoalValues('Close October and post receipt 4500001001', DEFAULT_PERIOD).companyCode).toBeUndefined();
  });

  it('gives the same output for the same input (INT-01 Q2, TEST-06)', () => {
    expect(extractGoalValues(STORYLINE_GOAL, DEFAULT_PERIOD)).toEqual(extractGoalValues(STORYLINE_GOAL, DEFAULT_PERIOD));
  });

  it.each(CLOSE_PHRASINGS.map((phrasing) => [phrasing.text, phrasing]))(
    'reads the expected company code and period from the close phrasing "%s" (INT-01 AC-27, R4)',
    (_text, phrasing) => {
      expect(extractGoalValues(phrasing.text, DEFAULT_PERIOD)).toEqual({
        companyCode: phrasing.companyCode,
        fiscalPeriod: phrasing.fiscalPeriod,
      });
    },
  );
});
