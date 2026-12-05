/**
 * Accrual entry for one uninvoiced receipt (R4; F-05 decisions 1 and 7).
 * Every amount, account and reference is taken unchanged from the receipt; the posting date is computed here.
 */
import type { Receipt } from '../ports/ledger.port';
import type { PostingLine } from './posting-rules';

export interface AccrualEntry {
  companyCode: string;
  postingDate: string;
  reference: string;
  currency: string;
  supplier: string;
  description: string;
  purchaseOrder: string;
  materialDocument: string;
  lines: PostingLine[];
}

const PERIOD_PATTERN = /^(\d{2})\/(\d{4})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FEBRUARY = 2;
const ZERO_AMOUNT = '0.00';

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Converts 'MM/YYYY' to the last day of that month as 'YYYY-MM-DD'. Throws on any other format. */
export function lastDayOfPeriod(fiscalPeriod: string): string {
  const match = PERIOD_PATTERN.exec(fiscalPeriod);
  if (!match) {
    throw new Error(`Not a period in the form MM/YYYY: '${fiscalPeriod}'`);
  }
  const [, monthText = '', yearText = ''] = match;
  const month = Number(monthText);
  const year = Number(yearText);
  const days = DAYS_IN_MONTH[month - 1];
  if (days === undefined) {
    throw new Error(`Not a month: '${fiscalPeriod}'`);
  }
  const lastDay = month === FEBRUARY && isLeapYear(year) ? days + 1 : days;
  return `${yearText}-${monthText}-${String(lastDay).padStart(2, '0')}`;
}

/** Debits the receipt's account and credits its offset account with the unchanged amount, dated at period end. */
export function buildAccrualEntry(receipt: Receipt, fiscalPeriod: string): AccrualEntry {
  return {
    companyCode: receipt.companyCode,
    postingDate: lastDayOfPeriod(fiscalPeriod),
    reference: receipt.purchaseOrder,
    currency: receipt.currency,
    supplier: receipt.supplier,
    description: receipt.description,
    purchaseOrder: receipt.purchaseOrder,
    materialDocument: receipt.materialDocument,
    lines: [
      { glAccount: receipt.glAccount, debit: receipt.amount, credit: ZERO_AMOUNT },
      { glAccount: receipt.offsetAccount, debit: ZERO_AMOUNT, credit: receipt.amount },
    ],
  };
}
