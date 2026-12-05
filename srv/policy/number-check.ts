/**
 * Number check on phrased model output (architecture 5.4; R4, R13). A model may not originate a figure:
 * every number in its raw output must appear in the instruction or in one of the input values.
 */

const NUMBER_TOKEN = /\d+(?:[.,]\d+)*/g;
const PLACEHOLDER = /\{(\w+)\}/g;

/** The number tokens of a text in order; '48,200.00' is one token. */
export function numberTokens(text: string): string[] {
  return text.match(NUMBER_TOKEN) ?? [];
}

/** Checks the raw output for foreign numbers, then replaces each {name} by values[name]. */
export function checkPhrasing(input: {
  output: string;
  instruction: string;
  values: Record<string, string>;
}): { ok: true; text: string } | { ok: false; offending: string[] } {
  const allowed = new Set<string>(numberTokens(input.instruction));
  for (const value of Object.values(input.values)) {
    for (const token of numberTokens(value)) {
      allowed.add(token);
    }
  }
  const offending = [...new Set(numberTokens(input.output).filter((token) => !allowed.has(token)))];
  if (offending.length > 0) {
    return { ok: false, offending };
  }
  const text = input.output.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.hasOwn(input.values, name) ? (input.values[name] ?? placeholder) : placeholder,
  );
  return { ok: true, text };
}
