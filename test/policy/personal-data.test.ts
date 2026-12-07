import { maskPersonalData } from '../../srv/policy/personal-data';
import { GOAL_WITH_PERSONAL_DATA, STORYLINE_GOAL, TYPED_EMAIL, TYPED_PHONE } from '../fixtures/classification-phrasings';

/**
 * INT-01 Q10 (a), R8: e-mail addresses and phone numbers typed into the conversation are replaced by fixed masks in
 * code before the text goes to a model. Pure function, tested without mocks (TEST-06).
 */
describe('maskPersonalData', () => {
  it('removes a typed e-mail address (INT-01 AC-38, R8)', () => {
    expect(maskPersonalData(GOAL_WITH_PERSONAL_DATA)).not.toContain(TYPED_EMAIL);
  });

  it('leaves no e-mail pattern behind (INT-01 AC-28, AC-38, R8)', () => {
    expect(maskPersonalData(GOAL_WITH_PERSONAL_DATA)).not.toMatch(/\S+@\S+/);
  });

  it('removes a typed phone number with country code (INT-01 AC-38, R8)', () => {
    const masked = maskPersonalData(GOAL_WITH_PERSONAL_DATA);
    expect([masked.includes(TYPED_PHONE), masked.includes('1234567'), masked.includes('+49')]).toEqual([false, false, false]);
  });

  it('removes a phone number written in groups of three (INT-01 AC-38, R8)', () => {
    expect(maskPersonalData('Call me on +84 912 345 678 when done')).not.toMatch(/912|345|678/);
  });

  it('keeps the goal before the personal data unchanged (INT-01 AC-38, Q10)', () => {
    expect(maskPersonalData(GOAL_WITH_PERSONAL_DATA).startsWith('Close October for company code 1010, reply to ')).toBe(true);
  });

  it('puts a mask where each value was, so the text still reads as a sentence (INT-01 AC-38, Q10)', () => {
    const masked = maskPersonalData(GOAL_WITH_PERSONAL_DATA);
    const tail = masked.slice('Close October for company code 1010, reply to '.length);
    const [beforeOr, afterOr] = tail.split(' or ');
    expect([beforeOr?.trim() !== '', afterOr?.trim() !== '']).toEqual([true, true]);
  });

  it('uses one fixed mask for every e-mail address (INT-01 Q10)', () => {
    expect(maskPersonalData('Reply to anna.berger@example.com')).toBe(maskPersonalData('Reply to demo.user@example.org'));
  });

  it('uses one fixed mask for every phone number (INT-01 Q10)', () => {
    expect(maskPersonalData('Call +49 30 1234567')).toBe(maskPersonalData('Call +84 912 345 678'));
  });

  it('leaves the storyline goal unchanged: company code 1010 is not a phone number (INT-01 AC-38, R4)', () => {
    expect(maskPersonalData(STORYLINE_GOAL)).toBe(STORYLINE_GOAL);
  });

  it.each([
    'Approve the accrual of 48,200.00 EUR',
    'Close period 10/2026 for company code 1010',
    'Close period 2026-10 for company code 1710',
  ])('leaves amounts, periods and company codes in "%s" unchanged (INT-01 AC-38, R4)', (text) => {
    expect(maskPersonalData(text)).toBe(text);
  });

  it('gives the same output for the same input (INT-01 Q10, TEST-06)', () => {
    expect(maskPersonalData(GOAL_WITH_PERSONAL_DATA)).toBe(maskPersonalData(GOAL_WITH_PERSONAL_DATA));
  });

  it('returns an empty text unchanged (INT-01 Q10)', () => {
    expect(maskPersonalData('')).toBe('');
  });
});
