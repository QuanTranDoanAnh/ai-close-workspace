/**
 * Clearing rule R10: clear automatically only when exactly one open item matches the bank line's
 * business partner and amount; otherwise hold with a reason naming the rule (R5).
 */
import type { OpenItem } from '../ports/ledger.port';
import { toCents } from './amounts';
import type { TextRef } from './permission-check';

/** A bank statement line as the clearing request carries it; amounts are two-decimal strings (R4). */
export interface BankLineInput {
  reference: string;
  businessPartner: string;
  amount: string;
  currency: string;
  valueDate: string;
}

export type ClearingDecision =
  { outcome: 'AUTO_CLEAR'; openItem: OpenItem } | { outcome: 'HOLD_FOR_APPROVAL'; reasonCode: 'NO_UNIQUE_MATCH'; text: TextRef };

/** Cents of an amount string, or undefined when it is not a two-decimal amount. */
function centsOrUndefined(amount: string): number | undefined {
  try {
    return toCents(amount);
  } catch {
    return undefined;
  }
}

/** Auto-clears only on exactly one candidate with the same business partner and amount. */
export function decideClearing(line: BankLineInput, candidates: OpenItem[]): ClearingDecision {
  const lineCents = centsOrUndefined(line.amount);
  const matches =
    lineCents === undefined
      ? []
      : candidates.filter((item) => item.businessPartner === line.businessPartner && centsOrUndefined(item.amount) === lineCents);
  const [match] = matches;
  if (matches.length === 1 && match) {
    return { outcome: 'AUTO_CLEAR', openItem: match };
  }
  return {
    outcome: 'HOLD_FOR_APPROVAL',
    reasonCode: 'NO_UNIQUE_MATCH',
    text: { key: 'reason.noUniqueMatch', args: [line.reference, String(matches.length)] },
  };
}
