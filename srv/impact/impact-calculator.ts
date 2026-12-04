import type { AccrualHistoryEntry } from '../ports/ledger.port';
import { fromCents, toCents } from '../policy/amounts';
import type { TextRef } from '../policy/permission-check';
import type { PostingLine } from '../policy/posting-rules';

/** Number of monthly amounts the anomaly check needs before it compares (R13, open question 7). */
const MIN_HISTORY_ENTRIES = 3;
/** An amount above this multiple of the mean is an anomaly (R13). */
const ANOMALY_FACTOR = 2;
const RANGE_PATTERN = /^(\d{8})-(\d{8})$/;

/** Reads the setting PNL_ACCOUNT_RANGES, for example '40000000-49999999,60000000-69999999' (R13). */
export function parseAccountRanges(
  value: string | null | undefined,
): { ok: true; ranges: [string, string][] } | { ok: false; text: TextRef } {
  const invalid = { ok: false as const, text: { key: 'setting.pnlAccountRangesInvalid', args: [value ?? ''] } };
  if (value === null || value === undefined || value.trim() === '') {
    return invalid;
  }
  const ranges: [string, string][] = [];
  for (const part of value.split(',')) {
    const match = RANGE_PATTERN.exec(part.trim());
    if (match === null) {
      return invalid;
    }
    const [, from = '', to = ''] = match;
    if (from > to) {
      return invalid;
    }
    ranges.push([from, to]);
  }
  return { ok: true, ranges };
}

function isInRanges(glAccount: string, ranges: [string, string][]): boolean {
  return ranges.some(([from, to]) => glAccount.length === from.length && glAccount >= from && glAccount <= to);
}

/** Effect on the result: credits minus debits on the P&L lines, '0.00' if there are none (R13). */
export function effectOnResult(lines: PostingLine[], ranges: [string, string][]): string {
  const cents = lines
    .filter((line) => isInRanges(line.glAccount, ranges))
    .reduce((sum, line) => sum + toCents(line.credit) - toCents(line.debit), 0);
  return fromCents(cents);
}

/** Divides and rounds half away from zero, in integer arithmetic. */
function divideRounded(numerator: number, denominator: number): number {
  const sign = numerator < 0 ? -1 : 1;
  return sign * Math.floor((2 * Math.abs(numerator) + denominator) / (2 * denominator));
}

/**
 * Compares an amount with the supplier's monthly history (R13; open question 7).
 * Fewer than three entries: no flag, no average. Flagged when the amount exceeds twice the exact mean.
 */
export function anomaly(amount: string, history: AccrualHistoryEntry[]): { isAnomaly: boolean; referenceAverage: string | null } {
  if (history.length < MIN_HISTORY_ENTRIES) {
    return { isAnomaly: false, referenceAverage: null };
  }
  const sum = history.reduce((total, entry) => total + toCents(entry.amount), 0);
  const count = history.length;
  return {
    isAnomaly: count * toCents(amount) > ANOMALY_FACTOR * sum,
    referenceAverage: fromCents(divideRounded(sum, count)),
  };
}

/** Approving removes the pending proposal from the blockers (R13; open question 8). */
export function blockersDelta(): number {
  return -1;
}
