import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads seed files and the service text bundle straight from disk, without CAP,
 * so that the pure policy and impact tests stay free of CAP and mocks (TEST-06).
 */

const ROOT = path.join(__dirname, '..', '..');

/** One row of a seed file, all values as strings. */
export type SeedRow = Record<string, string>;

/** Splits one line of a ';'-separated seed file, honouring double quotes. */
function splitLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === ';') {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

/** Rows of `db/data/<file>`, for example `seedRows('closeworkspace-Agents.csv')`. */
export function seedRows(file: string): SeedRow[] {
  const raw = fs.readFileSync(path.join(ROOT, 'db', 'data', file), 'utf8');
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = splitLine(lines[0] ?? '').map((name) => name.trim());
  return lines.slice(1).map((line) => {
    const values = splitLine(line);
    return Object.fromEntries(header.map((name, i) => [name, values[i] ?? '']));
  });
}

/** The value of a seeded setting, for example `seedSetting('AUTO_POST_LIMIT')`. */
export function seedSetting(code: string): string | undefined {
  return seedRows('closeworkspace-Settings.csv').find((row) => row.code === code)?.value;
}

/** Key-value pairs of `srv/_i18n/i18n.properties` (comments and blank lines skipped). */
export function serviceTexts(): Map<string, string> {
  const file = path.join(ROOT, 'srv', '_i18n', 'i18n.properties');
  const texts = new Map<string, string>();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator > 0) {
      texts.set(trimmed.slice(0, separator).trim(), trimmed.slice(separator + 1).trim());
    }
  }
  return texts;
}

/** Renders an i18n key with its placeholders `{0}`, `{1}`, ... the way the service bundle does. */
export function renderText(ref: { key: string; args: string[] }): string {
  const template = serviceTexts().get(ref.key);
  if (template === undefined) {
    throw new Error(`No service text for key ${ref.key}`);
  }
  return template.replace(/\{(\d+)\}/g, (_, index: string) => ref.args[Number(index)] ?? `{${index}}`);
}
