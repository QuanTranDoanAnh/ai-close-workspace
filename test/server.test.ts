import cds from '@sap/cds';
import type { MockModel } from '../mock-model/server';
import { startMockModel } from '../mock-model/server';
import { STORYLINE_DOCUMENTS, documentsOfRun, runRow, startTestRun, stepStatuses, usageOf } from './helpers/agent-run';
import { configureHub } from './helpers/hub-stand-in';
import { MOCK_USAGE } from './helpers/mock-model';
import { ROOT } from './helpers/model';
import { readRows } from './helpers/seed';

/**
 * The server started in the mock-model profile (F-10 Q12, decision 9): srv/server.ts writes SCRIPTED = false at
 * start, and a run reaches the storyline outcome through the mock model service without a binding or credentials
 * (AC-34, the automated part; the local run with npm run mock-model is recorded in verification.md).
 * `--profile` sets CDS_ENV for the process; it is restored once the server runs, so other test files keep their profile.
 */
const PREVIOUS_PROFILE = process.env.CDS_ENV;
cds.test(ROOT, '--profile', 'mock-model');

beforeAll(() => {
  if (PREVIOUS_PROFILE === undefined) {
    delete process.env.CDS_ENV;
  } else {
    process.env.CDS_ENV = PREVIOUS_PROFILE;
  }
});

describe('server start in the mock-model profile (srv/server.ts)', () => {
  it('runs with the mock-model profile and its hub configuration without a binding (F-10 AC-34)', () => {
    const hub = (cds.env.requires as unknown as Record<string, { mockServiceUrl?: unknown; credentials?: unknown }>).generativeAiHub;
    expect([new URL(String(hub?.mockServiceUrl)).hostname, hub?.credentials]).toEqual(['localhost', undefined]);
  });

  it('sets the setting SCRIPTED to false at server start (F-10 AC-34, Q12)', async () => {
    const rows = await readRows('closeworkspace.Settings', { code: 'SCRIPTED' });
    expect(rows.map((row) => row.value)).toEqual(['false']);
  });
});

describe('a run started in the mock-model profile without changing the setting (F-10 AC-34)', () => {
  let mock: MockModel;
  let runId: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    mock = await startMockModel({ port: 0 });
    restoreHub = configureHub({
      credentials: undefined,
      mockServiceUrl: mock.url,
      deploymentId: 'mock-deployment',
      modelName: 'mock-model',
    });
    ({ runId } = await startTestRun());
  });

  afterAll(async () => {
    restoreHub();
    await mock.close();
  });

  it('goes through the mock model service: six replies (F-10 AC-34)', () => {
    expect(mock.answers.filter((answer) => answer.status === 200)).toHaveLength(6);
  });

  it('reaches the storyline outcome: steps, documents 0100000001 to 0100000007, run waiting (F-10 AC-34, R1)', async () => {
    expect(await stepStatuses(runId)).toEqual(['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED']);
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
    expect((await runRow(runId)).status).toBe('WAITING_FOR_DECISION');
  });

  it('shows the token counts of the mock in ModelUsageStats (F-10 AC-34, AC-30)', async () => {
    const usage = Object.fromEntries(
      (await usageOf(runId)).map((row) => [
        String(row.consumer),
        { calls: Number(row.calls), inputTokens: Number(row.inputTokens), outputTokens: Number(row.outputTokens) },
      ]),
    );
    expect(usage).toEqual(MOCK_USAGE);
  });
});
