import cds from '@sap/cds';
import type { MockModel } from '../../mock-model/server';
import { startRun } from '../../srv/orchestrator/run-start';
import {
  CLOSE_USER,
  creationCounts,
  eventsBy,
  failedActivities,
  hasTextOf,
  runRow,
  startInput,
  stepStatus,
  textPattern,
  usageOf,
} from '../helpers/agent-run';
import { NOW, setSetting } from '../helpers/close-run';
import { configureMock, lookupsOf, spyOnReplay, startMock } from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);

/**
 * F-11 tests of the readiness check at the start of a live run against the mock model service (Q9): a deployment,
 * resource group or model the mock refuses stops the start with a plain-language message before anything is written
 * (AC-9, AC-10, AC-12); a mock that stops after the check fails step 1 as R7 requires (AC-28).
 */

/** What a refused start leaves behind. */
interface Refusal {
  failure: unknown;
  before: { runs: number; steps: number; events: number; usage: number; journal: number };
  after: { runs: number; steps: number; events: number; usage: number; journal: number };
  replayCalls: number;
}

async function counts(): Promise<{ runs: number; steps: number; events: number; usage: number; journal: number }> {
  return {
    ...(await creationCounts()),
    usage: (await readRows('closeworkspace.ModelUsageStats')).length,
    journal: (await readRows('sim.JournalEntries')).length,
  };
}

/** Starts a live run against the mock with parts of the model access replaced; waits for any agent work it starts. */
async function attemptStart(
  mock: MockModel,
  parts: { deploymentId?: string; resourceGroup?: string; modelName?: string },
): Promise<Refusal> {
  await test.data.reset();
  await setSetting('SCRIPTED', 'false');
  const restoreHub = configureMock(mock.url, parts);
  const replay = spyOnReplay();
  try {
    const before = await counts();
    const failure = await startRun(startInput(), { now: () => NOW }).then(
      async ({ settled }) => {
        await settled;
        return undefined;
      },
      (error: unknown) => error,
    );
    return { failure, before, after: await counts(), replayCalls: replay.calls() };
  } finally {
    jest.restoreAllMocks();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  }
}

function messageOf(failure: unknown): string {
  return String((failure as { message?: unknown } | undefined)?.message);
}

const DEPLOYMENT = (id: string): string => `/v2/lm/deployments/${id}`;
const MODELS = '/v2/lm/scenarios/foundation-models/models';

/** A refused start: the model access part replaced, the text key and names of the message, the expected lookups. */
interface RefusalCase {
  label: string;
  parts: { deploymentId?: string; resourceGroup?: string; modelName?: string };
  key: string;
  names: string[];
  criterion: string;
  lookups: { path: string; status: number }[];
}

const REFUSALS: RefusalCase[] = [
  {
    label: 'deployment unknown-deployment',
    parts: { deploymentId: 'unknown-deployment' },
    key: 'model.deploymentNotFound',
    names: ['unknown-deployment'],
    criterion: 'AC-9',
    lookups: [{ path: DEPLOYMENT('unknown-deployment'), status: 404 }],
  },
  {
    label: 'resource group other',
    parts: { resourceGroup: 'other' },
    key: 'model.resourceGroupNotAllowed',
    names: ['mock-deployment', 'other'],
    criterion: 'AC-10',
    lookups: [
      { path: DEPLOYMENT('mock-deployment'), status: 404 },
      { path: '/v2/admin/resourceGroups/other', status: 404 },
    ],
  },
  {
    label: 'model other-model',
    parts: { modelName: 'other-model' },
    key: 'model.modelNotAvailable',
    names: ['other-model', 'mock-deployment'],
    criterion: 'AC-12',
    lookups: [
      { path: DEPLOYMENT('mock-deployment'), status: 200 },
      { path: MODELS, status: 200 },
    ],
  },
];

describe.each(REFUSALS)('startRun against the mock model service with $label', ({ parts, key, names, criterion, lookups }) => {
  let mock: MockModel;
  let refusal: Refusal;

  beforeAll(async () => {
    mock = await startMock({ port: 0 });
    refusal = await attemptStart(mock, parts);
  });

  afterAll(async () => {
    await mock.close();
  });

  it(`refuses the start with status 400 (F-11 ${criterion}, R7)`, () => {
    expect(refusal.failure).toMatchObject({ name: 'RequestError', status: 400 });
  });

  it(`says in plain language why the run did not start (F-11 ${criterion}, R7)`, () => {
    expect(messageOf(refusal.failure)).toMatch(textPattern(key));
  });

  it(`names ${names.join(' and ')} in the message (F-11 ${criterion})`, () => {
    expect(names.filter((name) => !messageOf(refusal.failure).includes(name))).toEqual([]);
  });

  it(`gets the hub-documented answers to its lookups: ${lookups.map((lookup) => `${lookup.status} for ${lookup.path}`).join(', ')} (F-11 ${criterion}, AC-29)`, () => {
    for (const lookup of lookups) {
      expect(lookupsOf(mock)).toContainEqual(lookup);
    }
  });

  it(`sends the mock no completion request (F-11 ${criterion}, R7)`, () => {
    expect(mock.answers).toEqual([]);
  });

  it(`creates no run, no plan step and no trace event (F-11 ${criterion}, R7)`, () => {
    expect([refusal.after.runs, refusal.after.steps, refusal.after.events]).toEqual([
      refusal.before.runs,
      refusal.before.steps,
      refusal.before.events,
    ]);
  });

  it(`counts nothing in ModelUsageStats and posts nothing (F-11 ${criterion}, R13)`, () => {
    expect([refusal.after.usage, refusal.after.journal]).toEqual([refusal.before.usage, refusal.before.journal]);
  });

  it(`does not fall back to the replay adapter (F-11 ${criterion}, R7)`, () => {
    expect(refusal.replayCalls).toBe(0);
  });
});

describe('live run whose mock model service stops after the readiness check, before the first completion (R7)', () => {
  let mock: MockModel;
  let replay: { calls(): number };
  let runId: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    mock = await startMock({ port: 0 });
    restoreHub = configureMock(mock.url);
    replay = spyOnReplay();
    let closing: Promise<void> = Promise.resolve();
    const started = await startRun(startInput(), { now: () => NOW }).then((result) => {
      closing = mock.close();
      return result;
    });
    runId = started.runId;
    await started.settled;
    await closing;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('passed the readiness check: every lookup was answered 200 (F-11 AC-28)', () => {
    const lookups = lookupsOf(mock);
    expect([lookups.length > 0, lookups.every((lookup) => lookup.status === 200)]).toEqual([true, true]);
  });

  it('ends step 1 FAILED with an entry that the model service could not be reached (F-11 AC-28, R7)', async () => {
    const failed = (await failedActivities(runId)).filter((row) => row.agent_code === 'CLOSING_ADVISOR');
    expect([await stepStatus(runId, 1), hasTextOf(failed, 'model.serviceUnreachable')]).toEqual(['FAILED', true]);
  });

  it('writes no trace event for the failed call (F-11 AC-28, R7)', async () => {
    expect(await eventsBy(runId, CLOSE_USER)).toEqual([]);
  });

  it('counts no model call (F-11 AC-28, R7, R13)', async () => {
    expect(await usageOf(runId)).toEqual([]);
  });

  it('does not fall back to the replay adapter (F-11 AC-28, R7)', () => {
    expect(replay.calls()).toBe(0);
  });

  it('ends the run FAILED (F-11 AC-28, R7)', async () => {
    expect((await runRow(runId)).status).toBe('FAILED');
  });
});
