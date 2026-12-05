/**
 * Amounts as integer cents (R4, R13). Decimal strings come in with '.' and exactly two decimals,
 * for example '48200.00'. No floating-point arithmetic on amounts, no Intl: formatting is fixed en.
 */

const AMOUNT_PATTERN = /^(-?)(\d+)\.(\d{2})$/;

/** Converts '-48200.00' to -4820000. Throws an Error for anything that is not a two-decimal amount. */
export function toCents(amount: string): number {
  const match = AMOUNT_PATTERN.exec(amount);
  if (!match) {
    throw new Error(`Not an amount with two decimals: '${amount}'`);
  }
  const [, sign = '', whole = '', fraction = ''] = match;
  const cents = Number(whole) * 100 + Number(fraction);
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Amount out of range: '${amount}'`);
  }
  return sign === '-' && cents !== 0 ? -cents : cents;
}

/** Splits cents into sign, whole units and the two-digit fraction. */
function parts(cents: number): { sign: string; whole: string; fraction: string } {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Not an integer number of cents: ${String(cents)}`);
  }
  const absolute = Math.abs(cents);
  return {
    sign: cents < 0 ? '-' : '',
    whole: String(Math.trunc(absolute / 100)),
    fraction: String(absolute % 100).padStart(2, '0'),
  };
}

/** Converts -4820000 to '-48200.00'. */
export function fromCents(cents: number): string {
  const { sign, whole, fraction } = parts(cents);
  return `${sign}${whole}.${fraction}`;
}

/** Formats cents for texts with fixed en grouping: 4820000 gives '48,200.00'. */
export function formatAmount(cents: number): string {
  const { sign, whole, fraction } = parts(cents);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}.${fraction}`;
}
