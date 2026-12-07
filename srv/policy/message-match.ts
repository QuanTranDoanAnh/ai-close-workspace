import type { MessageIntent } from '../ports/model.port';

/**
 * Nearest stored message (INT-01 Q4 a, T9): a typed message gets the intent of the most similar stored example; when
 * even the nearest one is less similar than the threshold, it is OUT_OF_SCOPE. Similarity is measured in code on
 * normalised words: lower case, digits and punctuation dropped, stop words ignored, simple suffixes cut. Digits never
 * count, so a company code or an amount never decides the intent (R4). Pure: same input, same intent.
 */

export interface MessageExample {
  intent: MessageIntent;
  text: string;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'could',
  'do',
  'for',
  'from',
  'i',
  'in',
  'into',
  'is',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'our',
  'please',
  'so',
  'that',
  'the',
  'this',
  'to',
  'us',
  'we',
  'what',
  'with',
  'would',
  'you',
  'your',
]);

const SUFFIXES = ['ing', 'ers', 'er', 'ed', 'es', 's', 'e'];

/** Cuts one common suffix so that "close", "closing" and "closed" compare equal. */
function stem(word: string): string {
  for (const suffix of SUFFIXES) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/** The normalised words of a text, as a set. */
export function messageWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((word) => word !== '' && !STOP_WORDS.has(word))
    .map(stem);
  return new Set(words);
}

/** Dice coefficient of two word sets: 1 for equal sets, 0 for no shared word or an empty set. */
function similarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const word of left) {
    if (right.has(word)) {
      shared += 1;
    }
  }
  return (2 * shared) / (left.size + right.size);
}

/** The intent of the nearest example; OUT_OF_SCOPE below the threshold. The first of equally near examples wins. */
export function nearestIntent(text: string, examples: readonly MessageExample[], threshold: number): MessageIntent {
  const words = messageWords(text);
  let best: MessageIntent = 'OUT_OF_SCOPE';
  let bestScore = -1;
  for (const example of examples) {
    const score = similarity(words, messageWords(example.text));
    if (score > bestScore) {
      best = example.intent;
      bestScore = score;
    }
  }
  return bestScore >= threshold ? best : 'OUT_OF_SCOPE';
}
