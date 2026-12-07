/**
 * Company code and period of a close goal, read from the typed text in code (INT-01 Q2 a, R4): the model never
 * supplies them. A value the text does not name stays undefined; the start decision applies the defaults (Q1).
 * Pure: same text and default period, same result.
 */

export interface GoalValues {
  companyCode?: string;
  /** MM/YYYY */
  fiscalPeriod?: string;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const COMPANY_CODE = /\bcompany\s+code\s+(\d{4})\b/i;
const MONTH_SLASH_YEAR = /(?<![\d/])(\d{1,2})\/(\d{4})(?![\d/])/;
const YEAR_DASH_MONTH = /(?<![\d-])(\d{4})-(\d{1,2})(?![\d-])/;
const MONTH_NAME = new RegExp(`\\b(${MONTHS.join('|')})\\b(?:\\s+(\\d{4})\\b)?`, 'i');

/** MM/YYYY for a month number and a four-digit year; undefined for a month outside 1 to 12. */
function period(month: number, year: string): string | undefined {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return undefined;
  }
  return `${String(month).padStart(2, '0')}/${year}`;
}

/** The year part of a default period MM/YYYY. */
function yearOf(defaultPeriod: string): string {
  return defaultPeriod.split('/')[1] ?? '';
}

function readPeriod(text: string, defaultPeriod: string): string | undefined {
  const slash = MONTH_SLASH_YEAR.exec(text);
  if (slash) {
    return period(Number(slash[1]), slash[2] ?? '');
  }
  const dash = YEAR_DASH_MONTH.exec(text);
  if (dash) {
    return period(Number(dash[2]), dash[1] ?? '');
  }
  const named = MONTH_NAME.exec(text);
  if (named) {
    const month = MONTHS.indexOf((named[1] ?? '').toLowerCase()) + 1;
    const year = named[2] ?? yearOf(defaultPeriod);
    return year === '' ? undefined : period(month, year);
  }
  return undefined;
}

/** The company code after "company code" and the period the text names; undefined for what it does not name. */
export function extractGoalValues(text: string, defaultPeriod: string): GoalValues {
  return {
    companyCode: COMPANY_CODE.exec(text)?.[1],
    fiscalPeriod: readPeriod(text, defaultPeriod),
  };
}
