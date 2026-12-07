import cds from '@sap/cds';
import type { TextRef } from '../policy/permission-check';
import { RequestError } from './request-error';

/** Renders a text of srv/_i18n/i18n.properties with its placeholders, in the locale of the current request (I18N-08, I18N-09). */
export function renderText(text: TextRef): string {
  const rendered = cds.i18n.bundle4('i18n').at(text.key, text.args);
  return rendered ?? [text.key, ...text.args].join(' ');
}

/** A RequestError with the rendered text as message; the text reference is kept for callers that reword it. */
export function requestError(status: number, text: TextRef, cause?: unknown): RequestError {
  return new RequestError(status, renderText(text), { text, ...(cause !== undefined && { cause }) });
}

const MONTH_KEYS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** The name of a period MM/YYYY for titles, for example "October 2026" (INT-01 D9); an unreadable period as it is. */
export function periodName(fiscalPeriod: string): string {
  const match = /^(\d{2})\/(\d{4})$/.exec(fiscalPeriod);
  const month = MONTH_KEYS[Number(match?.[1] ?? 0) - 1];
  if (match === null || month === undefined) {
    return fiscalPeriod;
  }
  return renderText({ key: 'period.name', args: [renderText({ key: `period.month.${month}`, args: [] }), match[2] ?? ''] });
}
