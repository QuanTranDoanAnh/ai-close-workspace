import { checkPhrasing, numberTokens } from '../../srv/policy/number-check';

const VALUES = { amount: '48,200.00', limit: '25,000.00' };
const INSTRUCTION = 'Say that the amount of the proposal is above the auto-post limit.';

describe('numberTokens (architecture 5.4)', () => {
  it('finds formatted amounts as one token each (F-05 AC-25, R4)', () => {
    expect(numberTokens('48,200.00 EUR is above 25,000.00 EUR')).toEqual(['48,200.00', '25,000.00']);
  });

  it('finds no token in a text without digits (F-05 AC-25, R4)', () => {
    expect(numberTokens('{amount} EUR is above {limit} EUR')).toEqual([]);
  });
});

describe('checkPhrasing (R4, R13)', () => {
  it('substitutes the placeholders amount and limit after generation (F-05 AC-25, R4, R13)', () => {
    expect(checkPhrasing({ output: '{amount} EUR is above {limit} EUR', instruction: INSTRUCTION, values: VALUES })).toEqual({
      ok: true,
      text: '48,200.00 EUR is above 25,000.00 EUR',
    });
  });

  it('rejects an output with the amount 48,300.00 that is not in the input data (F-05 AC-25, R4, R13)', () => {
    const result = checkPhrasing({ output: '48,300.00 EUR is above the limit', instruction: INSTRUCTION, values: VALUES });
    expect(result).toEqual({ ok: false, offending: ['48,300.00'] });
  });

  it('rejects an output with the date 2026-11-02 that is not in the input data (F-05 AC-25, R4, R13)', () => {
    const result = checkPhrasing({ output: 'Held on 2026-11-02', instruction: INSTRUCTION, values: VALUES });
    expect(result.ok).toBe(false);
  });

  it('accepts a figure that is one of the input values (F-05 AC-25, R4, R13)', () => {
    const result = checkPhrasing({ output: '48,200.00 EUR is above {limit} EUR', instruction: INSTRUCTION, values: VALUES });
    expect(result).toEqual({ ok: true, text: '48,200.00 EUR is above 25,000.00 EUR' });
  });

  it('accepts a number that the instruction contains (F-05 AC-25, R4, R13)', () => {
    const result = checkPhrasing({ output: 'Rule R1 holds {amount} EUR', instruction: 'Name rule R1.', values: VALUES });
    expect(result).toEqual({ ok: true, text: 'Rule R1 holds 48,200.00 EUR' });
  });
});
