import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { captureLog } from '../helpers/agent-run';
import { stringsOf } from '../helpers/hub-stand-in';
import type { DirectAnswer } from '../helpers/mock-model';
import {
  FORBIDDEN_FIGURES,
  FORBIDDEN_IDENTITY,
  MOCK_CONFIG,
  MOCK_DATA_FILE,
  MOCK_RUN_KEYS,
  modelContentOf,
  sendCompletion,
  sendToMock,
  sleepRecorder,
  startMock,
} from '../helpers/mock-model';
import { ROOT } from '../helpers/model';

/**
 * F-11 tests of what the mock model service is and holds: no identity of its own, no request body in its log, no
 * figure in its model content (R4, R8, intent 11); its imports (AC-3); and the addresses the tests use (AC-25).
 */

const MOCK_FOLDER = path.join(ROOT, 'mock-model');
const SCENARIOS_FILE = path.join(MOCK_FOLDER, 'scenarios.json');

const SCENARIOS: [string, string][] = [
  ['server-error-accruals-2-2', 'ACCRUALS/2/2'],
  ['rate-limit-advisor-1-1', 'CLOSING_ADVISOR/1/1'],
  ['slow-reply-advisor-1-1', 'CLOSING_ADVISOR/1/1'],
  ['input-filter-accruals-2-1', 'ACCRUALS/2/1'],
  ['output-filter-accruals-2-1', 'ACCRUALS/2/1'],
  ['malformed-reply-accruals-2-3', 'ACCRUALS/2/3'],
  ['figure-in-tool-call-accruals-2-3', 'ACCRUALS/2/3'],
];

/** Every answer of the AC-9 to AC-19 cases: the refusals, every scenario's answers, and the lookups. */
interface Collected {
  scenario: string;
  answer: DirectAnswer;
}

let collected: Collected[];
let logged: string[];

beforeAll(async () => {
  logged = captureLog('mock-model');
  collected = [];
  const plain = await startMock({ port: 0, delays: true, sleep: sleepRecorder().sleep });
  try {
    const refusals = [
      sendToMock(plain.url, `/v2/lm/deployments/unknown-deployment`),
      sendToMock(plain.url, `/v2/lm/deployments/${MOCK_CONFIG.deploymentId}`, { resourceGroup: 'other' }),
      sendToMock(plain.url, '/v2/admin/resourceGroups/other'),
      sendToMock(plain.url, `/v2/lm/deployments/${MOCK_CONFIG.deploymentId}`, { resourceGroup: null }),
      sendToMock(plain.url, '/v2/lm/scenarios/foundation-models/models'),
      sendCompletion(plain.url, 'ACCRUALS/2/1', { deploymentId: 'unknown-deployment' }),
      sendCompletion(plain.url, 'ACCRUALS/2/1', { resourceGroup: 'other' }),
      sendCompletion(plain.url, 'ACCRUALS/2/1', { resourceGroup: null }),
      sendCompletion(plain.url, 'ACCRUALS/2/1', { modelName: 'other-model' }),
    ];
    for (const answer of await Promise.all(refusals)) {
      collected.push({ scenario: '', answer });
    }
    for (const key of MOCK_RUN_KEYS) {
      collected.push({ scenario: '', answer: await sendCompletion(plain.url, key) });
    }
  } finally {
    await plain.close();
  }
  for (const [scenario] of SCENARIOS) {
    const mock = await startMock({ port: 0, scenario, sleep: sleepRecorder().sleep });
    try {
      for (const key of MOCK_RUN_KEYS) {
        collected.push({ scenario, answer: await sendCompletion(mock.url, key) });
      }
    } finally {
      await mock.close();
    }
  }
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe('mock model service: no identity of its own (F-11 AC-24, R8, intent 11)', () => {
  it('holds no SAP or Joule identity, e-mail address or credential in its data file (F-11 AC-24, R8)', () => {
    expect(fs.readFileSync(MOCK_DATA_FILE, 'utf8')).not.toMatch(FORBIDDEN_IDENTITY);
  });

  it('holds no SAP or Joule identity, e-mail address or credential in its scenarios file (F-11 AC-24, R8)', () => {
    expect(fs.readFileSync(SCENARIOS_FILE, 'utf8')).not.toMatch(FORBIDDEN_IDENTITY);
  });

  it('holds no SAP or Joule identity, e-mail address or credential in any answer of the refusals, lookups and scenarios (F-11 AC-24, R8)', () => {
    expect(collected.filter((entry) => FORBIDDEN_IDENTITY.test(entry.answer.text)).map((entry) => entry.answer.text)).toEqual([]);
  });

  it('holds no SAP or Joule identity, e-mail address or credential in its log lines (F-11 AC-24, R8)', () => {
    expect(logged.filter((line) => FORBIDDEN_IDENTITY.test(line))).toEqual([]);
  });

  it('writes no request body into its log (F-11 AC-24, R8)', () => {
    expect(logged.filter((line) => /prompt_templating|listUninvoicedReceipts|messages_history/.test(line))).toEqual([]);
  });

  it('names the delay in ms in the log line of a completion: 1200 for CLOSING_ADVISOR/1/1 (F-11 AC-4)', () => {
    expect(logged.some((line) => line.includes('CLOSING_ADVISOR/1/1') && /\b1200\b/.test(line))).toBe(true);
  });

  it('names the scenario in its start line (F-11 AC-13)', () => {
    expect(logged.some((line) => line.includes('server-error-accruals-2-2'))).toBe(true);
  });
});

describe('mock model service: no figure in its model content (F-11 AC-24, R4)', () => {
  it.each(FORBIDDEN_FIGURES)('puts no %s into the model content of any answer (F-11 AC-24, R4)', (figure) => {
    expect(collected.filter((entry) => modelContentOf(entry.answer.body).includes(figure))).toEqual([]);
  });

  it('puts no date into any answer (F-11 AC-24, R4)', () => {
    expect(collected.filter((entry) => /\d{4}-\d{2}-\d{2}/.test(stringsOf(entry.answer.body)))).toEqual([]);
  });

  it('puts the injected 48000.00 only into the answer of the FIGURE_IN_TOOL_CALL scenario at ACCRUALS/2/3 (F-11 AC-19, AC-24, R4)', () => {
    const holders = collected.filter((entry) => modelContentOf(entry.answer.body).includes('48000.00'));
    expect(holders.map((entry) => entry.scenario)).toEqual(['figure-in-tool-call-accruals-2-3']);
  });
});

describe('mock model service: imports (F-11 AC-3, INT-01 D7)', () => {
  const files = fs.readdirSync(MOCK_FOLDER).filter((file) => file.endsWith('.ts'));

  /** The module names a source imports or requires, type-only imports included. */
  const importsOf = (source: string): string[] =>
    [...source.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');

  /** A pure policy module, imported from the mock folder: `../srv/policy/<name>`, no deeper path. */
  const POLICY_IMPORT = /^\.\.\/srv\/policy\/[a-z][a-z0-9-]*$/;
  const EXAMPLES_IMPORT = '../srv/adapters/model/message-examples.json';

  const allowed = (name: string): boolean =>
    name.startsWith('node:') ||
    name === '@sap/cds' ||
    name === 'zod' ||
    (name.startsWith('./') && !name.includes('..')) ||
    POLICY_IMPORT.test(name) ||
    name === EXAMPLES_IMPORT;

  it.each(files)(
    'imports in %s only node:*, @sap/cds, zod, local files, pure srv/policy/ modules and the shared example list; nothing from the AI SDK, the service, other srv/ paths or test/ (F-11 AC-3, INT-01 D7)',
    (file) => {
      const modules = importsOf(fs.readFileSync(path.join(MOCK_FOLDER, file), 'utf8'));
      expect(modules.filter((name) => !allowed(name))).toEqual([]);
    },
  );

  const policyModules = [
    ...new Set(
      files.flatMap((file) =>
        importsOf(fs.readFileSync(path.join(MOCK_FOLDER, file), 'utf8'))
          .filter((name) => POLICY_IMPORT.test(name))
          .map((name) => name.replace('../srv/policy/', '')),
      ),
    ),
  ];

  it('imports at least one srv/policy/ module, the shared message matcher (INT-01 D7)', () => {
    expect(policyModules).toContain('message-match');
  });

  it.each(policyModules)(
    'imports in srv/policy/%s no CAP, no AI SDK, no clock, no random numbers and no environment, and no runtime module outside srv/policy/ (F-11 AC-3, INT-01 D7)',
    (name) => {
      const source = fs.readFileSync(path.join(ROOT, 'srv', 'policy', `${name}.ts`), 'utf8');
      const runtimeImports = [...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((match) => match[1] ?? '');
      expect({
        outside: runtimeImports.filter((module) => !(module.startsWith('./') && !module.includes('..'))),
        impure: /@sap\/cds|@sap-ai-sdk|['"]ai['"]|Date\.now|new Date\(|Math\.random|process\.env/.test(source),
      }).toEqual({ outside: [], impure: false });
    },
  );
});

describe('tests of the mock model service: addresses (F-11 AC-25, TEST-04)', () => {
  it('uses only 127.0.0.1 or localhost addresses in test/ (F-11 AC-25, TEST-04)', () => {
    const output = execFileSync('git', ['grep', '--untracked', '-n', '-h', '-o', '-E', 'https?://[^ \'"`)]*', '--', 'test'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const hosts = output
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => line.replace(/^\d+:/, ''))
      .map((address) => /^https?:\/\/([^/:]*)/.exec(address)?.[1] ?? '');
    expect(hosts.filter((host) => !['127.0.0.1', 'localhost'].includes(host))).toEqual([]);
  });
});
