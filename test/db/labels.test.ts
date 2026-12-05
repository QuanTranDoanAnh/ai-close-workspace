import fs from 'node:fs';
import path from 'node:path';
import type { Csn } from '../helpers/model';
import { DOMAIN_ENTITIES, ROOT, TECHNICAL_ELEMENTS, elementsOf, loadModel } from '../helpers/model';

/** Text type codes of the lint kit (tools/lint/standards.config.mjs, i18nTextTypes, I18N-02). */
const TEXT_TYPES = [
  'XACT',
  'XBUT',
  'XCKL',
  'XCOL',
  'XFLD',
  'XGRP',
  'XLNK',
  'XLOG',
  'XLST',
  'XMIT',
  'XMSG',
  'XRBL',
  'XSEL',
  'XTIT',
  'XTOL',
  'YINS',
  'YMSG',
  'NOTR',
];
const TEXT_TYPE_COMMENT = new RegExp(`^#\\s*(${TEXT_TYPES.join('|')})(,\\s*\\d+)?(\\s*:.*)?$`);
const I18N_REF = /^\{i18n>([^}]+)\}$/;

let csn: Csn;

beforeAll(async () => {
  csn = await loadModel();
});

/** Every labelled element of the 15 domain entities as [entity, element, title]. */
function labelledElements(): [string, string, string | undefined][] {
  return DOMAIN_ENTITIES.flatMap((entity) =>
    Object.entries(elementsOf(csn, `closeworkspace.${entity}`))
      .filter(([name]) => !TECHNICAL_ELEMENTS.includes(name))
      .map(([name, el]): [string, string, string | undefined] => [entity, name, el['@title']]),
  );
}

/** Keys of db/_i18n/i18n.properties mapped to the comment line directly above them. */
function readBundle(): Map<string, string | undefined> {
  const lines = fs.readFileSync(path.join(ROOT, 'db', '_i18n', 'i18n.properties'), 'utf8').split(/\r?\n/);
  const bundle = new Map<string, string | undefined>();
  let comment: string | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      comment = undefined;
    } else if (line.startsWith('#')) {
      comment = line;
    } else {
      const match = /^([^=:\s]+)\s*[=:]/.exec(line);
      if (match?.[1]) {
        bundle.set(match[1], comment);
      }
      comment = undefined;
    }
  }
  return bundle;
}

describe('domain model labels (db/labels.cds)', () => {
  it('labels every non-technical element of the 15 domain entities with an i18n reference (F-02 AC-8)', () => {
    const elements = labelledElements();
    const unlabelled = elements.filter(([, , title]) => !I18N_REF.test(title ?? '')).map(([entity, name]) => `${entity}.${name}`);
    expect(elements.length).toBeGreaterThan(DOMAIN_ENTITIES.length);
    expect(unlabelled).toEqual([]);
  });

  it('defines every label key in the model text file with a text-type comment above it (F-02 AC-8)', () => {
    const bundle = readBundle();
    const keys = [...new Set(labelledElements().map(([, , title]) => I18N_REF.exec(title ?? '')?.[1] ?? ''))];
    const missing = keys.filter((key) => !bundle.has(key));
    const uncommented = keys.filter((key) => bundle.has(key) && !TEXT_TYPE_COMMENT.test(bundle.get(key) ?? ''));
    expect(keys).not.toContain('');
    expect(missing).toEqual([]);
    expect(uncommented).toEqual([]);
  });

  it('labels TraceEvents.outcome with an i18n key that has an #XFLD comment (F-05 AC-37)', () => {
    const title = elementsOf(csn, 'closeworkspace.TraceEvents').outcome?.['@title'];
    const key = I18N_REF.exec(title ?? '')?.[1] ?? '';
    expect(key).not.toBe('');
    expect(readBundle().get(key)).toMatch(/^#\s*XFLD(:|\s|$)/);
  });

  it('keeps @title out of db/schema.cds, db/sim-schema.cds and the service models (F-02 AC-8)', () => {
    const files = [
      path.join(ROOT, 'db', 'schema.cds'),
      path.join(ROOT, 'db', 'sim-schema.cds'),
      ...fs
        .readdirSync(path.join(ROOT, 'srv'), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.cds'))
        .map((file) => path.join(ROOT, 'srv', file)),
    ];
    const withTitle = files.filter((file) => fs.readFileSync(file, 'utf8').includes('@title'));
    expect(withTitle).toEqual([]);
  });
});
