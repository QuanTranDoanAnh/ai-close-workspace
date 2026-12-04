/**
 * Posting rules: R1 (auto-post limit), R2 (second company code) and R5 (reason naming the rule).
 * The limit is a setting passed in as cents; it is never a literal here.
 */
import { formatAmount, toCents } from './amounts';
import type { TextRef } from './permission-check';

/** One line of a requested journal entry; amounts are two-decimal strings (R4). */
export interface PostingLine {
  glAccount: string;
  debit: string;
  credit: string;
  partnerCompanyCode?: string;
}

export type PostingDecision =
  { outcome: 'AUTO_POST' } | { outcome: 'HOLD_FOR_APPROVAL'; reasonCode: 'OVER_LIMIT' | 'SECOND_COMPANY_CODE'; text: TextRef };

const SUPPORTED_CURRENCY = 'EUR';
const NON_NEGATIVE_AMOUNT = /^\d+\.\d{2}$/;

/** Reads the AUTO_POST_LIMIT setting value. Missing, unreadable or negative values are refused. */
export function parseAutoPostLimit(value: string | null | undefined): { ok: true; cents: number } | { ok: false; text: TextRef } {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!NON_NEGATIVE_AMOUNT.test(text)) {
    return { ok: false, text: { key: 'setting.autoPostLimitInvalid', args: [value ?? ''] } };
  }
  return { ok: true, cents: toCents(text) };
}

/** The own company code plus every partner company code of the lines, sorted and distinct. */
export function affectedCompanyCodes(companyCode: string, lines: PostingLine[]): string[] {
  const codes = new Set<string>([companyCode]);
  for (const line of lines) {
    if (line.partnerCompanyCode) {
      codes.add(line.partnerCompanyCode);
    }
  }
  return [...codes].sort();
}

/** Decides between automatic posting and a hold. The amount is the sum of the debits. */
export function decidePosting(input: {
  companyCode: string;
  currency: string;
  lines: PostingLine[];
  limitCents: number;
}): { ok: true; decision: PostingDecision } | { ok: false; text: TextRef } {
  if (input.currency !== SUPPORTED_CURRENCY) {
    return { ok: false, text: { key: 'posting.currencyNotSupported', args: [input.currency] } };
  }
  const amountCents = input.lines.reduce((sum, line) => sum + toCents(line.debit), 0);
  const codes = affectedCompanyCodes(input.companyCode, input.lines);
  const overLimit = amountCents > input.limitCents;
  const secondCompanyCode = codes.length > 1;
  const amount = formatAmount(amountCents);
  const limit = formatAmount(input.limitCents);
  const codeList = codes.join(', ');
  if (overLimit && secondCompanyCode) {
    return hold('SECOND_COMPANY_CODE', { key: 'reason.overLimitAndSecondCompanyCode', args: [amount, limit, codeList] });
  }
  if (secondCompanyCode) {
    return hold('SECOND_COMPANY_CODE', { key: 'reason.secondCompanyCode', args: [codeList] });
  }
  if (overLimit) {
    return hold('OVER_LIMIT', { key: 'reason.overLimit', args: [amount, limit] });
  }
  return { ok: true, decision: { outcome: 'AUTO_POST' } };
}

function hold(reasonCode: 'OVER_LIMIT' | 'SECOND_COMPANY_CODE', text: TextRef): { ok: true; decision: PostingDecision } {
  return { ok: true, decision: { outcome: 'HOLD_FOR_APPROVAL', reasonCode, text } };
}
