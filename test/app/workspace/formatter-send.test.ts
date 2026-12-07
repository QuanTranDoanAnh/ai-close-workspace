import formatter from '../../../app/workspace/webapp/model/formatter';
import type { TextSource } from '../../../app/workspace/webapp/model/formatter';

/**
 * INT-01 plan task 11: the Conversation input can be submitted only with a text that is not blank and while no
 * message is being sent (AC-21, AC-22). `canSend(text, isSending)` is a formatter of the Close Workspace app.
 */
const echo: TextSource = { getText: (key: string): string => key };

function canSend(text: string | undefined, isSending: boolean): boolean {
  return formatter.canSend.call(echo, text, isSending);
}

describe('formatter.canSend', () => {
  it('allows sending the storyline goal while nothing is being sent (INT-01 AC-4, AC-22)', () => {
    expect(canSend('Close October for company code 1010 and show me what is blocking', false)).toBe(true);
  });

  it('refuses an empty text (INT-01 AC-22)', () => {
    expect(canSend('', false)).toBe(false);
  });

  it('refuses a text of spaces only (INT-01 AC-22)', () => {
    expect(canSend('   ', false)).toBe(false);
  });

  it('refuses a text of spaces and line breaks only (INT-01 AC-22)', () => {
    expect(canSend(' \n\t ', false)).toBe(false);
  });

  it('refuses a missing text (INT-01 AC-22)', () => {
    expect(canSend(undefined, false)).toBe(false);
  });

  it('refuses a second submit while a message is being sent (INT-01 AC-21, R6)', () => {
    expect(canSend('Close October for company code 1010 and show me what is blocking', true)).toBe(false);
  });

  it('allows a single character (INT-01 AC-22)', () => {
    expect(canSend('x', false)).toBe(true);
  });
});
