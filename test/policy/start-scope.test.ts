import { decideStart } from '../../srv/policy/start-scope';

/**
 * INT-01 Q1 (a), Q3 (a)+(d), Q9 (b), D5 (a), R9: whether a close request from the conversation may start a run.
 * Missing values are taken from the defaults; only the default company code and period may be closed (D5); the
 * company code must be one of the controller's (R9); no second run while one for the same company code and period
 * is not COMPLETED or FAILED (Q9). Pure function, tested without mocks (TEST-06).
 */
const DEFAULTS = { companyCode: '1010', fiscalPeriod: '10/2026' };
const CONTROLLER_CODES = ['1010', '1710'];

type RunStatus = 'PLANNING' | 'RUNNING' | 'WAITING_FOR_DECISION' | 'COMPLETED' | 'FAILED';

function run(
  status: RunStatus,
  companyCode = '1010',
  fiscalPeriod = '10/2026',
): {
  id: string;
  title: string;
  companyCode: string;
  fiscalPeriod: string;
  status: RunStatus;
} {
  return {
    id: '000000c0-0000-4000-8000-000000000001',
    title: 'Close October 2026 for company code 1010',
    companyCode,
    fiscalPeriod,
    status,
  };
}

function decide(
  extracted: { companyCode?: string; fiscalPeriod?: string },
  options: { userCompanyCodes?: string[]; unfinishedRuns?: ReturnType<typeof run>[]; defaults?: typeof DEFAULTS } = {},
): ReturnType<typeof decideStart> {
  return decideStart({
    extracted,
    defaults: options.defaults ?? DEFAULTS,
    userCompanyCodes: options.userCompanyCodes ?? CONTROLLER_CODES,
    unfinishedRuns: options.unfinishedRuns ?? [],
  });
}

describe('decideStart', () => {
  it('starts 1010, 10/2026 with nothing assumed when the goal names both (INT-01 AC-4)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' })).toEqual({
      kind: 'START',
      companyCode: '1010',
      fiscalPeriod: '10/2026',
      assumed: { companyCode: false, fiscalPeriod: false },
    });
  });

  it('takes company code 1010 from the defaults and marks it assumed (INT-01 AC-9, Q1)', () => {
    expect(decide({ fiscalPeriod: '10/2026' })).toEqual({
      kind: 'START',
      companyCode: '1010',
      fiscalPeriod: '10/2026',
      assumed: { companyCode: true, fiscalPeriod: false },
    });
  });

  it('takes period 10/2026 from the defaults and marks it assumed (INT-01 AC-10, Q1)', () => {
    expect(decide({ companyCode: '1010' })).toEqual({
      kind: 'START',
      companyCode: '1010',
      fiscalPeriod: '10/2026',
      assumed: { companyCode: false, fiscalPeriod: true },
    });
  });

  it('takes both values from the defaults and marks both assumed (INT-01 AC-11, Q1)', () => {
    expect(decide({})).toEqual({
      kind: 'START',
      companyCode: '1010',
      fiscalPeriod: '10/2026',
      assumed: { companyCode: true, fiscalPeriod: true },
    });
  });

  it('refuses company code 2000, outside the controller company codes (INT-01 AC-15, Q3, R9)', () => {
    expect(decide({ companyCode: '2000', fiscalPeriod: '10/2026' })).toMatchObject({ kind: 'REFUSE', reason: 'COMPANY_CODE' });
  });

  it('refuses company code 1710 although the controller may act on it: only 1010 is closable (INT-01 AC-15, Q3 a)', () => {
    expect(decide({ companyCode: '1710', fiscalPeriod: '10/2026' })).toMatchObject({ kind: 'REFUSE', reason: 'COMPANY_CODE' });
  });

  it('refuses period 11/2026: only 10/2026 is closable (INT-01 AC-15, Q3 d)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '11/2026' })).toMatchObject({ kind: 'REFUSE', reason: 'PERIOD' });
  });

  it('refuses period 09/2026, an earlier period (INT-01 AC-15, Q3 d)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '09/2026' })).toMatchObject({ kind: 'REFUSE', reason: 'PERIOD' });
  });

  it('refuses 1010 for a user whose company codes do not include it (INT-01 AC-15, R9)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { userCompanyCodes: ['1710'] })).toMatchObject({
      kind: 'REFUSE',
      reason: 'COMPANY_CODE',
    });
  });

  it('refuses the default 1010 too when the goal names no company code and the user may not act on 1010 (INT-01 AC-9, R9)', () => {
    expect(decide({ fiscalPeriod: '10/2026' }, { userCompanyCodes: ['1710'] })).toMatchObject({ kind: 'REFUSE', reason: 'COMPANY_CODE' });
  });

  it('refuses a user with no company code at all (INT-01 AC-15, R9)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { userCompanyCodes: [] })).toMatchObject({
      kind: 'REFUSE',
      reason: 'COMPANY_CODE',
    });
  });

  it.each<RunStatus>(['PLANNING', 'RUNNING', 'WAITING_FOR_DECISION'])(
    'refuses a second run while a run for 1010, 10/2026 is %s (INT-01 AC-25, Q9 b, R6)',
    (status) => {
      expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { unfinishedRuns: [run(status)] })).toMatchObject({
        kind: 'REFUSE',
        reason: 'UNFINISHED_RUN',
      });
    },
  );

  it('refuses a second run also when the values of the new goal were assumed (INT-01 AC-25, Q9 b)', () => {
    expect(decide({}, { unfinishedRuns: [run('WAITING_FOR_DECISION')] })).toMatchObject({ kind: 'REFUSE', reason: 'UNFINISHED_RUN' });
  });

  it.each<RunStatus>(['COMPLETED', 'FAILED'])('starts while the only run for 1010, 10/2026 is %s (INT-01 AC-25, Q9 b)', (status) => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { unfinishedRuns: [run(status)] })).toMatchObject({
      kind: 'START',
    });
  });

  it('starts while the unfinished run is for another period, 09/2026 (INT-01 AC-25, Q9 b)', () => {
    expect(
      decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { unfinishedRuns: [run('WAITING_FOR_DECISION', '1010', '09/2026')] }),
    ).toMatchObject({ kind: 'START' });
  });

  it('starts while the unfinished run is for another company code, 1710 (INT-01 AC-25, Q9 b)', () => {
    expect(decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { unfinishedRuns: [run('RUNNING', '1710', '10/2026')] })).toMatchObject(
      { kind: 'START' },
    );
  });

  it('takes the closable scope from the defaults, not from constants: with defaults 1710 and 11/2026, 1010 is refused (INT-01 D5, Q3)', () => {
    expect(
      decide({ companyCode: '1010', fiscalPeriod: '10/2026' }, { defaults: { companyCode: '1710', fiscalPeriod: '11/2026' } }),
    ).toMatchObject({ kind: 'REFUSE', reason: 'COMPANY_CODE' });
  });

  it('starts 1710 and 11/2026 when those are the defaults (INT-01 D5, Q1)', () => {
    expect(decide({}, { defaults: { companyCode: '1710', fiscalPeriod: '11/2026' } })).toEqual({
      kind: 'START',
      companyCode: '1710',
      fiscalPeriod: '11/2026',
      assumed: { companyCode: true, fiscalPeriod: true },
    });
  });

  it('gives the same decision for the same input and leaves the input unchanged (INT-01 Q9, TEST-06)', () => {
    const input = {
      extracted: { companyCode: '1010' },
      defaults: { ...DEFAULTS },
      userCompanyCodes: [...CONTROLLER_CODES],
      unfinishedRuns: [run('COMPLETED')],
    };
    const copy = structuredClone(input);
    expect(decideStart(input)).toEqual(decideStart(input));
    expect(input).toEqual(copy);
  });
});
