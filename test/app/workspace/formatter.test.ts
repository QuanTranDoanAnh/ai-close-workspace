import fs from 'node:fs';
import path from 'node:path';
import formatter, { presentStatus } from '../../../app/workspace/webapp/model/formatter';
import type { TextSource } from '../../../app/workspace/webapp/model/formatter';
import { ROOT } from '../../helpers/model';
import { STATUS_MAPPING, VOCABULARY } from '../../helpers/status-vocabulary';

const I18N_FILE = path.join(ROOT, 'app', 'workspace', 'webapp', 'i18n', 'i18n.properties');

/** A text source that returns the key itself, so that a result shows which i18n key the formatter used. */
const echo: TextSource = { getText: (key: string): string => key };

/** One key of the app's i18n file with its text and the line above it. */
interface I18nEntry {
  key: string;
  text: string;
  lineAbove: string;
}

function i18nEntries(): I18nEntry[] {
  const lines = fs.readFileSync(I18N_FILE, 'utf8').split(/\r?\n/);
  const entries: I18nEntry[] = [];
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const separator = trimmed.indexOf('=');
    if (trimmed === '' || trimmed.startsWith('#') || separator <= 0) {
      return;
    }
    entries.push({
      key: trimmed.slice(0, separator).trim(),
      text: trimmed.slice(separator + 1).trim(),
      lineAbove: (lines[index - 1] ?? '').trim(),
    });
  });
  return entries;
}

function textOf(key: string): string | undefined {
  return i18nEntries().find((entry) => entry.key === key)?.text;
}

const STATUS_ROWS = STATUS_MAPPING.map((row) => ({
  kind: row.kind,
  code: row.code,
  key: row.entry.key,
  state: row.entry.state,
  icon: row.entry.icon || 'none',
  expected: { text: row.entry.key, state: row.entry.state, icon: row.entry.icon },
}));
const VOCABULARY_KEYS = Object.values(VOCABULARY).map((entry) => [entry.key, entry.text] as const);
const RUN_CODES = STATUS_MAPPING.filter((row) => row.kind === 'RUN');

describe('shared status formatter: presentStatus', () => {
  it.each(STATUS_ROWS)('maps $kind $code to $key, state $state, icon $icon (F-06 AC-28, R13)', ({ kind, code, expected }) => {
    expect(presentStatus(echo, kind, code)).toEqual(expected);
  });

  it('maps proposal REVERSED to "Reversed" in the None state without an icon (F-06 AC-28)', () => {
    expect(presentStatus(echo, 'PROPOSAL', 'REVERSED')).toEqual({ text: 'status.reversed', state: 'None', icon: '' });
  });

  it('maps proposal APPROVED to "In progress" (F-06 AC-28)', () => {
    expect(presentStatus(echo, 'PROPOSAL', 'APPROVED')?.text).toBe('status.inProgress');
  });

  it('maps run PLANNING and RUNNING both to "In progress" (F-06 AC-28)', () => {
    expect([presentStatus(echo, 'RUN', 'PLANNING')?.text, presentStatus(echo, 'RUN', 'RUNNING')?.text]).toEqual([
      'status.inProgress',
      'status.inProgress',
    ]);
  });

  it('gives undefined for an unknown code (F-06 AC-28, R13)', () => {
    expect(presentStatus(echo, 'RUN', 'UNKNOWN_CODE')).toBeUndefined();
  });

  it('gives undefined for an empty code (F-06 AC-28)', () => {
    expect(presentStatus(echo, 'PLAN_STEP', undefined)).toBeUndefined();
  });

  it('gives undefined for a code of another kind: scheduled-check ACTIVE is not a run status (F-06 AC-28)', () => {
    expect(presentStatus(echo, 'RUN', 'ACTIVE')).toBeUndefined();
  });

  it('returns the text the text source gives for the key, not a literal (F-06 AC-28, I18N-02)', () => {
    const upper: TextSource = { getText: (key: string): string => `<${key}>` };
    expect(presentStatus(upper, 'RUN', 'COMPLETED')?.text).toBe('<status.done>');
  });
});

describe('shared status formatter: i18n texts', () => {
  it.each(VOCABULARY_KEYS)('defines %s exactly once in the app i18n file (F-06 AC-28, I18N-02)', (key) => {
    expect(i18nEntries().filter((entry) => entry.key === key)).toHaveLength(1);
  });

  it.each(VOCABULARY_KEYS)('puts a text-type comment above %s (F-06 AC-28, I18N-02)', (key) => {
    expect(i18nEntries().find((entry) => entry.key === key)?.lineAbove).toMatch(/^#[XY][A-Z]{3}\b/);
  });

  it.each(VOCABULARY_KEYS)('gives %s the 9.2 wording "%s" (F-06 AC-28)', (key, text) => {
    expect(textOf(key)).toBe(text);
  });
});

describe('shared status formatter: run status functions', () => {
  it.each(RUN_CODES.map((row) => [row.code, row.entry.key, row] as const))(
    'runStatusText gives %s the key %s (F-06 AC-29, AC-15)',
    (code, key) => {
      expect(formatter.runStatusText.call(echo, code)).toBe(key);
    },
  );

  it.each(RUN_CODES.map((row) => [row.code, row.entry.state] as const))(
    'runStatusState gives %s the state %s (F-06 AC-29, AC-15)',
    (code, state) => {
      expect(formatter.runStatusState.call(echo, code)).toBe(state);
    },
  );

  it.each(RUN_CODES.map((row) => [row.code, row.entry.icon || 'none', row] as const))(
    'runStatusIcon gives %s the icon %s (F-06 AC-29)',
    (code, _icon, row) => {
      expect(formatter.runStatusIcon.call(echo, code)).toBe(row.entry.icon);
    },
  );

  it('runStatusState returns only None, Information, Warning, Success or Error (F-06 AC-29)', () => {
    const states = new Set(RUN_CODES.map((row) => formatter.runStatusState.call(echo, row.code)));
    for (const state of states) {
      expect(['None', 'Information', 'Warning', 'Success', 'Error']).toContain(state);
    }
  });
});

describe('shared status formatter: mode, sender and AI notice', () => {
  it('modeText gives SIMULATED the key mode.simulated (F-06 AC-15)', () => {
    expect(formatter.modeText.call(echo, 'SIMULATED')).toBe('mode.simulated');
  });

  it('modeText gives LIVE the key mode.live (F-06 AC-15)', () => {
    expect(formatter.modeText.call(echo, 'LIVE')).toBe('mode.live');
  });

  it('defines mode.simulated as "Simulated" with a text-type comment (F-06 AC-15)', () => {
    const entry = i18nEntries().find((row) => row.key === 'mode.simulated');
    expect(entry?.text).toBe('Simulated');
    expect(entry?.lineAbove).toMatch(/^#[XY][A-Z]{3}\b/);
  });

  it('senderText gives USER the key sender.user (F-06 AC-15)', () => {
    expect(formatter.senderText.call(echo, 'USER')).toBe('sender.user');
  });

  it('senderText gives ASSISTANT the key sender.assistant (F-06 AC-15)', () => {
    expect(formatter.senderText.call(echo, 'ASSISTANT')).toBe('sender.assistant');
  });

  it('aiNoticeText gives an ASSISTANT message the AI notice key aiNotice.text (F-06 AC-17)', () => {
    expect(formatter.aiNoticeText.call(echo, 'ASSISTANT')).toBe('aiNotice.text');
  });

  it('aiNoticeText gives a USER message no AI notice (F-06 AC-17)', () => {
    expect(formatter.aiNoticeText.call(echo, 'USER')).toBe('');
  });

  it('aiNoticeText gives a SIGNAL message no AI notice (F-06 AC-17)', () => {
    expect(formatter.aiNoticeText.call(echo, 'SIGNAL')).toBe('');
  });

  it.each(['mode.simulated', 'mode.live', 'sender.user', 'sender.assistant', 'aiNotice.text'])(
    'defines %s once with a text-type comment and a non-empty text (F-06 AC-15, AC-17, I18N-02)',
    (key) => {
      const entries = i18nEntries().filter((row) => row.key === key);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.lineAbove).toMatch(/^#[XY][A-Z]{3}\b/);
      expect(entries[0]?.text).toBeTruthy();
    },
  );
});

describe('shared formatter: sample data notice (decision 6)', () => {
  it.each([
    ['SIMULATED', 'SIMULATED', true],
    ['SIMULATED', 'LIVE', true],
    ['SIMULATED', undefined, true],
    ['LIVE', 'SIMULATED', true],
    ['LIVE', 'LIVE', false],
    ['LIVE', undefined, false],
    [undefined, 'SIMULATED', true],
    [undefined, 'LIVE', false],
    [undefined, undefined, false],
  ] as const)('with setting MODE %s and run mode %s, sampleDataVisible returns %s (F-06 AC-10)', (settingMode, runMode, expected) => {
    expect(formatter.sampleDataVisible.call(echo, settingMode, runMode)).toBe(expected);
  });
});
