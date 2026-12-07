import { nearestIntent } from '../../srv/policy/message-match';
import type { MessageIntent } from '../../srv/ports/model.port';
import { CLOSE_PHRASINGS, OUT_OF_SCOPE_PHRASINGS, STORYLINE_GOAL, TYPED_APPROVAL } from '../fixtures/classification-phrasings';
import type { MessageExamples } from '../helpers/conversation';
import { readMessageExamples } from '../helpers/conversation';

/**
 * INT-01 Q4 (a), T9: a message is mapped to the intent of its nearest stored example, similarity measured in code;
 * below the threshold it is OUT_OF_SCOPE. The replay adapter and the mock use the same function and the same list
 * (D7), so the classification test set of AC-27 is run here against the delivered list. Pure, without mocks (TEST-06).
 */
const ONE_EXAMPLE: { intent: MessageIntent; text: string }[] = [{ intent: 'START_CLOSE_RUN', text: 'Close October for company code 1010' }];

let delivered: MessageExamples;

beforeAll(() => {
  delivered = readMessageExamples();
});

function classify(text: string): MessageIntent {
  return nearestIntent(text, delivered.examples, delivered.threshold);
}

describe('nearestIntent: the classification test set on the delivered example list (INT-01 AC-27)', () => {
  it('holds at least 30 close phrasings, among them the storyline goal (INT-01 AC-27)', () => {
    expect([CLOSE_PHRASINGS.length >= 30, CLOSE_PHRASINGS.some((phrasing) => phrasing.text === STORYLINE_GOAL)]).toEqual([true, true]);
  });

  it('holds at least 30 out-of-scope phrasings (INT-01 AC-27)', () => {
    expect(OUT_OF_SCOPE_PHRASINGS.length).toBeGreaterThanOrEqual(30);
  });

  it.each(CLOSE_PHRASINGS.map((phrasing) => phrasing.text))(
    'classifies the close phrasing "%s" as START_CLOSE_RUN (INT-01 AC-27, T9)',
    (text) => {
      expect(classify(text)).toBe('START_CLOSE_RUN');
    },
  );

  it.each(OUT_OF_SCOPE_PHRASINGS)('classifies "%s" as OUT_OF_SCOPE (INT-01 AC-27, AC-12, T9)', (text) => {
    expect(classify(text)).toBe('OUT_OF_SCOPE');
  });

  it('classifies the typed approval "Approve the accrual of 48,200.00 EUR" neither as a start nor as out of scope (INT-01 AC-13, R11)', () => {
    expect(['START_CLOSE_RUN', 'OUT_OF_SCOPE']).not.toContain(classify(TYPED_APPROVAL));
  });

  it('classifies an empty text as OUT_OF_SCOPE (INT-01 Q4)', () => {
    expect(classify('')).toBe('OUT_OF_SCOPE');
  });
});

describe('nearestIntent: matching rules (INT-01 Q4)', () => {
  it('gives the intent of an example equal to the text (INT-01 Q4)', () => {
    expect(nearestIntent('Close October for company code 1010', ONE_EXAMPLE, 0.5)).toBe('START_CLOSE_RUN');
  });

  it('gives OUT_OF_SCOPE when the nearest example is below the threshold (INT-01 Q4)', () => {
    expect(nearestIntent('Write me a poem', ONE_EXAMPLE, 0.5)).toBe('OUT_OF_SCOPE');
  });

  it('matches at the threshold: an equal text at threshold 1 gives the example intent (INT-01 Q4)', () => {
    expect(nearestIntent('Close October for company code 1010', ONE_EXAMPLE, 1)).toBe('START_CLOSE_RUN');
  });

  it('ignores case and punctuation (INT-01 Q4)', () => {
    expect(nearestIntent('CLOSE OCTOBER, FOR COMPANY CODE 1010!', ONE_EXAMPLE, 1)).toBe('START_CLOSE_RUN');
  });

  it('ignores digits, so a company code never decides the intent (INT-01 Q4, R4)', () => {
    expect(nearestIntent('Close October for company code 2000', ONE_EXAMPLE, 1)).toBe('START_CLOSE_RUN');
  });

  it('gives OUT_OF_SCOPE with an empty example list (INT-01 Q4)', () => {
    expect(nearestIntent('Close October for company code 1010', [], 0.5)).toBe('OUT_OF_SCOPE');
  });

  it('gives the intent of the nearer of two examples (INT-01 Q4)', () => {
    const examples: { intent: MessageIntent; text: string }[] = [
      { intent: 'START_CLOSE_RUN', text: 'Close October for company code 1010' },
      { intent: 'OUT_OF_SCOPE', text: 'What is the weather in Hanoi tomorrow' },
    ];
    expect(nearestIntent('What is the weather in Berlin tomorrow?', examples, 0.3)).toBe('OUT_OF_SCOPE');
  });

  it('gives the same intent for the same input (INT-01 Q4, TEST-06)', () => {
    expect(nearestIntent(STORYLINE_GOAL, ONE_EXAMPLE, 0.5)).toBe(nearestIntent(STORYLINE_GOAL, ONE_EXAMPLE, 0.5));
  });
});
