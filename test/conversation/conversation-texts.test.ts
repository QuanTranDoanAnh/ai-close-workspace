import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../helpers/model';

/**
 * INT-01 service texts of the conversation (plan, i18n service texts; D2, D9): each new key exists with a text-type
 * comment above it, holds no digit except placeholders (R4, AC-8), and names no SAP, Joule, mock or simulation
 * (AC-35, intent 11). One failure text per F-11 cause says the message could not be processed and nothing started.
 */
const FILE = path.join(ROOT, 'srv', '_i18n', 'i18n.properties');

/** The F-11 causes of a failed classification, one `conversation.failed.<cause>` text each (D2). */
const CAUSES = [
  'timeout',
  'callFailed',
  'answerInvalid',
  'serviceUnreachable',
  'deploymentNotFound',
  'modelNotAvailable',
  'resourceGroupNotAllowed',
  'startCheckFailed',
  'tooManyRequests',
  'requestBlocked',
  'replyFiltered',
  'hubNotConfigured',
];

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const CONVERSATION_KEYS = [
  'conversation.runStarted',
  'conversation.assumedCompanyCode',
  'conversation.assumedPeriod',
  'conversation.assumedBoth',
  'conversation.outOfScope',
  'conversation.companyCodeNotClosable',
  'conversation.periodNotClosable',
  'conversation.runNotFinished',
  'conversation.selectRunFirst',
  'conversation.chooseNewFirst',
  'conversation.notAvailableYet',
  'conversation.textRequired',
  'conversation.textTooLong',
  ...CAUSES.map((cause) => `conversation.failed.${cause}`),
];

interface Entry {
  text: string;
  comment: string;
}

/** Key, text and the comment line directly above, of every entry of the service i18n file. */
function entries(): Map<string, Entry> {
  const lines = fs.readFileSync(FILE, 'utf8').split(/\r?\n/);
  const result = new Map<string, Entry>();
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const separator = trimmed.indexOf('=');
    if (trimmed === '' || trimmed.startsWith('#') || separator <= 0) {
      return;
    }
    result.set(trimmed.slice(0, separator).trim(), { text: trimmed.slice(separator + 1).trim(), comment: (lines[index - 1] ?? '').trim() });
  });
  return result;
}

describe('service texts of the conversation (srv/_i18n/i18n.properties; INT-01 plan)', () => {
  it.each(CONVERSATION_KEYS)('defines %s with a text-type comment above it (INT-01 AC-35, I18N rules)', (key) => {
    const entry = entries().get(key);
    expect([entry !== undefined && entry.text !== '', /^#[XY][A-Z]{3}\s*:/.test(entry?.comment ?? '')]).toEqual([true, true]);
  });

  it.each(CONVERSATION_KEYS)('puts no digit into %s except placeholders (INT-01 AC-8, R4, R13)', (key) => {
    const text = entries().get(key)?.text;
    expect([text !== undefined, /\d/.test((text ?? '').replace(/\{\d+\}/g, ''))]).toEqual([true, false]);
  });

  it('names no SAP, Joule, mock or simulation in any conversation text (INT-01 AC-35, intent 11)', () => {
    const all = entries();
    const texts = CONVERSATION_KEYS.map((key) => all.get(key)?.text ?? '');
    expect([texts.every((text) => text !== ''), texts.filter((text) => /\bSAP\b|joule|\bmock|simulat/i.test(text))]).toEqual([true, []]);
  });

  it.each(CAUSES)(
    'says in conversation.failed.%s that the message could not be processed and that nothing was started (INT-01 D2, FD-09, R7)',
    (cause) => {
      const text = entries().get(`conversation.failed.${cause}`)?.text ?? '';
      expect([/could not be processed/i.test(text), /nothing was started/i.test(text)]).toEqual([true, true]);
    },
  );

  it.each(MONTHS)('defines the month name period.month.%s for run titles (INT-01 D9)', (month) => {
    const entry = entries().get(`period.month.${month}`);
    expect([entry !== undefined && /^[A-Z][a-z]+$/.test(entry.text), /^#X[A-Z]{3}\s*:/.test(entry?.comment ?? '')]).toEqual([true, true]);
  });

  it('names October as period.month.october (INT-01 AC-4, D9)', () => {
    expect(entries().get('period.month.october')?.text).toBe('October');
  });
});
