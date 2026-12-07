/**
 * Masking of typed personal data before a text goes to a model (INT-01 Q10 a, R8). Pure: same text, same result.
 * Every e-mail address becomes one fixed mask, every phone number another; the rest of the text stays as typed.
 */

const EMAIL_MASK = '[email]';
const PHONE_MASK = '[phone]';

const EMAIL = /[^\s@]+@[^\s@]+/g;
/**
 * A phone number: a leading "+" with at least seven digits in groups, or three or more digit groups separated by
 * spaces or dashes. Company codes, periods (10/2026, 2026-10), amounts and document numbers do not match.
 */
const PHONE = /\+\d[\d\s-]{5,}\d|\b\d{2,4}(?:[\s-]\d{2,4}){2,}\b/g;

/** The text with every e-mail address and phone number replaced by its mask. */
export function maskPersonalData(text: string): string {
  return text.replace(EMAIL, EMAIL_MASK).replace(PHONE, PHONE_MASK);
}
