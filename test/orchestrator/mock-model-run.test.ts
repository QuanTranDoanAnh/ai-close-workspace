import cds from '@sap/cds';
import type { MockModel, MockModelAnswer } from '../../mock-model/server';
import { startMockModel } from '../../mock-model/server';
import { startRun } from '../../srv/orchestrator/run-start';
import {
  ACCRUALS_USER,
  STORYLINE_DOCUMENTS,
  creationCounts,
  documentsOfRun,
  failedActivities,
  hasTextOf,
  journalOfRun,
  pendingProposals,
  runRow,
  startInput,
  startTestRun,
  stepStatus,
  stepStatuses,
  textPattern,
  usageOf,
} from '../helpers/agent-run';
import { NOW, proposalsOf, runFigures, setSetting } from '../helpers/close-run';
import { unusedLocalUrl } from '../helpers/http-stand-in';
import { configureHub, messagesOf, stringsOf } from '../helpers/hub-stand-in';
import type { MockFiles, RecordingProxy } from '../helpers/mock-model';
import {
  FORBIDDEN_FIGURES,
  MOCK_RUN_KEYS,
  MOCK_USAGE,
  asAnswer,
  modelContentOf,
  spyOnReplay,
  startRecordingProxy,
  toolInputsOf,
  usageOfAnswer,
  writeMockFiles,
} from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents, readRows } from '../helpers/seed';

const test = cds.test(ROOT);

/** Hub configuration of the mock-model profile: the mock's address, deployment and model, no binding (AC-28, AC-15). */
function configureMock(url: string): () => void {
  return configureHub({ credentials: undefined, mockServiceUrl: url, deploymentId: 'mock-deployment', modelName: 'mock-model' });
}

function usageTable(rows: Row[]): Record<string, { calls: number; inputTokens: number; outputTokens: number }> {
  const table: Record<string, { calls: number; inputTokens: number; outputTokens: number }> = {};
  for (const row of rows) {
    table[String(row.consumer)] = {
      calls: Number(row.calls),
      inputTokens: Number(row.inputTokens),
      outputTokens: Number(row.outputTokens),
    };
  }
  return table;
}

/** The sums of the token counts the mock reported, per consumer (from the key `CONSUMER/step/call`). */
function reportedUsage(answers: readonly MockModelAnswer[]): Record<string, { calls: number; inputTokens: number; outputTokens: number }> {
  const table: Record<string, { calls: number; inputTokens: number; outputTokens: number }> = {};
  for (const answer of answers.filter((entry) => entry.status === 200)) {
    const consumer = answer.key.split('/')[0] ?? '';
    const tokens = usageOfAnswer(answer.body);
    const sum = (table[consumer] ??= { calls: 0, inputTokens: 0, outputTokens: 0 });
    sum.calls += 1;
    sum.inputTokens += tokens.inputTokens;
    sum.outputTokens += tokens.outputTokens;
  }
  return table;
}

/** What a run leaves behind, read before the seed is loaded again (AC-31). */
interface RunFacts {
  statuses: string[];
  documents: string[];
  proposals: { amount: number; reasonCode: unknown }[];
}

async function factsOf(runId: string): Promise<RunFacts> {
  return {
    statuses: await stepStatuses(runId),
    documents: await documentsOfRun(runId),
    proposals: (await pendingProposals(runId)).map((row) => ({ amount: cents(row.amount), reasonCode: row.reasonCode })),
  };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('mock model run: steps 1 and 2 through the live adapter on the local mock model service (AD-15; scenes 1 and 2)', () => {
  let mock: MockModel;
  let replay: { calls(): number };
  let runId: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    mock = await startMockModel({ port: 0 });
    restoreHub = configureMock(mock.url);
    replay = spyOnReplay();
    ({ runId } = await startTestRun());
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    restoreHub();
    await mock.close();
    await setSetting('SCRIPTED', 'true');
  });

  it('listens on a local address started by the test itself (F-10 AC-36, TEST-04)', () => {
    expect(['127.0.0.1', 'localhost']).toContain(new URL(mock.url).hostname);
  });

  it('ends step 1 DONE, step 2 NEEDS_DECISION and leaves steps 3, 4 and 5 NOT_STARTED (F-10 AC-28)', async () => {
    expect(await stepStatuses(runId)).toEqual(['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED']);
  });

  it('posts documents 0100000001 to 0100000007, all by AGENT_ACCR_01 (F-10 AC-28, R1, R9)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
    expect([...new Set((await journalOfRun(runId)).map((line) => line.postedBy))]).toEqual([ACCRUALS_USER]);
  });

  it('posts receipt 4500001001 at 25,000.00 EUR without approval, at the limit (F-10 AC-28, R1)', async () => {
    const lines = (await journalOfRun(runId)).filter((line) => line.reference === '4500001001');
    expect(lines.map((line) => cents(line.debit) + cents(line.credit))).toEqual([2500000, 2500000]);
    expect((await proposalsOf(runId)).filter((row) => cents(row.amount) === 2500000)).toEqual([]);
  });

  it('holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly (F-10 AC-28, R1, R13)', async () => {
    const proposals = await proposalsOf(runId);
    expect(proposals).toHaveLength(1);
    expect(cents(proposals[0]?.amount)).toBe(4820000);
    expect(proposals[0]).toMatchObject({ status: 'PENDING', reasonCode: 'OVER_LIMIT' });
    expect(Boolean(proposals[0]?.isAnomaly)).toBe(true);
  });

  it('counts postingsAuto 7 and blockersNow 6 and leaves the run WAITING_FOR_DECISION (F-10 AC-28, R13)', async () => {
    const figures = await runFigures(runId);
    expect([figures.postingsAuto, Number(figures.blockersNow), (await runRow(runId)).status]).toEqual([7, 6, 'WAITING_FOR_DECISION']);
  });

  it('never calls the replay adapter (F-10 AC-28, AD-15)', () => {
    expect(replay.calls()).toBe(0);
  });

  it('answers every model call of steps 1 and 2 from the mock: the six keys, in call order per consumer, each with status 200 (F-10 AC-28)', () => {
    const byConsumer = (consumer: string): string[] =>
      mock.answers.filter((answer) => answer.key.startsWith(`${consumer}/`)).map((answer) => answer.key);
    expect(byConsumer('CLOSING_ADVISOR')).toEqual(MOCK_RUN_KEYS.filter((key) => key.startsWith('CLOSING_ADVISOR/')));
    expect(byConsumer('ACCRUALS')).toEqual(MOCK_RUN_KEYS.filter((key) => key.startsWith('ACCRUALS/')));
    expect(mock.answers.map((answer) => [answer.key, answer.status]).sort()).toEqual(MOCK_RUN_KEYS.map((key) => [key, 200]).sort());
  });

  it('keeps the accruals step within the 8-iteration limit (F-10 AC-28, R7)', () => {
    expect(mock.answers.filter((answer) => answer.key.startsWith('ACCRUALS/')).length).toBeLessThanOrEqual(8);
  });

  it.each(FORBIDDEN_FIGURES)('puts no %s into the model content of any reply (F-10 AC-29, R4, R13)', (figure) => {
    for (const answer of mock.answers) {
      expect(stringsOf(answer.body)).not.toContain(figure);
    }
  });

  it('puts no date into any reply (F-10 AC-29, R4)', () => {
    for (const answer of mock.answers) {
      expect(stringsOf(answer.body)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });

  it('reports the creation time of every reply as 0, not as a date in disguise (F-10 AC-29, R4)', () => {
    for (const answer of mock.answers) {
      expect(asAnswer(answer.body).final_result?.created).toBe(0);
    }
  });

  it('serves no phrasing: every reply is a tool selection or the final result "Done." (F-10 AC-29, R4, R13)', () => {
    const shapesOf = (consumer: string): string[] =>
      mock.answers
        .filter((answer) => answer.key.startsWith(`${consumer}/`))
        .map((answer) => {
          const choice = asAnswer(answer.body).final_result?.choices?.[0];
          return (choice?.message?.tool_calls ?? []).length > 0
            ? `${String(choice?.finish_reason)}:tools`
            : `${String(choice?.finish_reason)}:${String(choice?.message?.content)}`;
        });
    expect(mock.answers.filter((answer) => !/^(CLOSING_ADVISOR|ACCRUALS)\//.test(answer.key))).toEqual([]);
    expect(shapesOf('CLOSING_ADVISOR')).toEqual(['tool_calls:tools', 'stop:Done.']);
    expect(shapesOf('ACCRUALS')).toEqual(['tool_calls:tools', 'tool_calls:tools', 'tool_calls:tools', 'stop:Done.']);
  });

  it('counts per consumer the calls and the token sums the mock reported: CLOSING_ADVISOR 2 / 1,550 / 24, ACCRUALS 4 / 8,860 / 467 (F-10 AC-30, R13)', async () => {
    expect(usageTable(await usageOf(runId))).toEqual(MOCK_USAGE);
  });

  it('counts exactly what the mock reported in its replies (F-10 AC-30, R13)', async () => {
    expect(usageTable(await usageOf(runId))).toEqual(reportedUsage(mock.answers));
  });

  it('counts input and output tokens greater than 0 for both consumers (F-10 AC-30)', async () => {
    for (const row of Object.values(usageTable(await usageOf(runId)))) {
      expect([row.inputTokens > 0, row.outputTokens > 0]).toEqual([true, true]);
    }
  });
});

describe('mock model run twice on a freshly loaded seed, each time with a newly started mock (architecture 12, repeatability)', () => {
  let first: { answers: readonly MockModelAnswer[]; facts: RunFacts };
  let second: { answers: readonly MockModelAnswer[]; facts: RunFacts };
  let proxy: RecordingProxy;

  async function runOnce(throughProxy: boolean): Promise<{ answers: readonly MockModelAnswer[]; facts: RunFacts }> {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    const mock = await startMockModel({ port: 0 });
    let url = mock.url;
    if (throughProxy) {
      proxy = await startRecordingProxy(mock.url);
      url = proxy.url;
    }
    const restoreHub = configureMock(url);
    try {
      const { runId } = await startTestRun();
      return { answers: [...mock.answers], facts: await factsOf(runId) };
    } finally {
      restoreHub();
      await mock.close();
      await setSetting('SCRIPTED', 'true');
    }
  }

  beforeAll(async () => {
    first = await runOnce(false);
    second = await runOnce(true);
  });

  afterAll(async () => {
    await proxy?.close();
  });

  it('gives both runs the same replies in the same order within each consumer (F-10 AC-31)', () => {
    const ofConsumer = (answers: readonly MockModelAnswer[], consumer: string): readonly MockModelAnswer[] =>
      answers.filter((answer) => answer.key.startsWith(`${consumer}/`));
    expect(first.answers.length).toBe(MOCK_RUN_KEYS.length);
    expect(second.answers.length).toBe(first.answers.length);
    for (const consumer of ['CLOSING_ADVISOR', 'ACCRUALS']) {
      expect(ofConsumer(first.answers, consumer).length).toBeGreaterThan(0);
      expect(ofConsumer(second.answers, consumer)).toEqual(ofConsumer(first.answers, consumer));
    }
  });

  it('gives both runs the storyline outcome with documents 0100000001 to 0100000007 and the 48,200.00 EUR proposal (F-10 AC-31, R1)', () => {
    const expected: RunFacts = {
      statuses: ['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'],
      documents: STORYLINE_DOCUMENTS,
      proposals: [{ amount: 4820000, reasonCode: 'OVER_LIMIT' }],
    };
    expect([first.facts, second.facts]).toEqual([expected, expected]);
  });

  it('refers in every tool input only to values found in a tool result of the same request (F-10 AC-29, R4)', () => {
    const inputs = proxy.calls.flatMap((call) => toolInputsOf(call.answer).map((input) => ({ input, call })));
    expect(inputs.length).toBeGreaterThan(0);
    for (const { input, call } of inputs) {
      const toolResults = stringsOf(messagesOf(call.body).filter((message) => message.role === 'tool'));
      for (const value of Object.values(input)) {
        expect([value, toolResults.includes(String(value))]).toEqual([value, true]);
      }
    }
  });

  it('refers in tool inputs to material documents 5000002001 to 5000002008 only (F-10 AC-29, R4)', () => {
    const values = proxy.calls.flatMap((call) => toolInputsOf(call.answer).flatMap((input) => Object.values(input)));
    expect(values.filter((value) => !/^500000200[1-8]$/.test(String(value)))).toEqual([]);
  });

  it('puts no figure into the model content of the replies the proxy saw (F-10 AC-29, R4, R13)', () => {
    for (const call of proxy.calls) {
      const content = modelContentOf(call.answer);
      expect(FORBIDDEN_FIGURES.filter((figure) => content.includes(figure))).toEqual([]);
    }
  });
});

describe('live run start with no model service listening at the configured address (F-11 AC-27, amends F-10 AC-32)', () => {
  let replay: { calls(): number };
  let failure: unknown;
  let durationMs: number;
  let before: { runs: number; steps: number; events: number };
  let usageBefore: number;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = configureMock(await unusedLocalUrl());
    replay = spyOnReplay();
    before = await creationCounts();
    usageBefore = (await readRows('closeworkspace.ModelUsageStats')).length;
    const began = Date.now();
    failure = await startRun(startInput(), { now: () => NOW }).then(
      async ({ settled }) => {
        await settled;
        return undefined;
      },
      (error: unknown) => error,
    );
    durationMs = Date.now() - began;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('refuses the start with status 503 (F-11 AC-27, R7)', () => {
    expect(failure).toMatchObject({ name: 'RequestError', status: 503 });
  });

  it('refuses the start within 15 seconds (F-11 AC-27, R7)', () => {
    expect(durationMs).toBeLessThan(15000);
  });

  it('says in plain language that the model service could not be reached, so the run did not start (F-11 AC-27, R7)', () => {
    expect(String((failure as { message?: unknown } | undefined)?.message)).toMatch(textPattern('model.serviceUnreachableAtStart'));
  });

  it('creates no run, no plan step and no trace event (F-11 AC-27, R7)', async () => {
    expect(await creationCounts()).toEqual(before);
  });

  it('counts nothing in ModelUsageStats (F-11 AC-27, R13)', async () => {
    expect((await readRows('closeworkspace.ModelUsageStats')).length).toBe(usageBefore);
  });

  it('does not fall back to the replay adapter (F-11 AC-27, R7)', () => {
    expect(replay.calls()).toBe(0);
  });
});

describe('mock model run whose mock has no reply for accruals call 3 (R7)', () => {
  let mock: MockModel;
  let files: MockFiles;
  let runId: string;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    files = writeMockFiles({ dropResponse: ['ACCRUALS/2/3'], dropTokens: ['ACCRUALS/2/3'] });
    mock = await startMockModel({ port: 0, responsesFile: files.responsesFile, dataFile: files.dataFile });
    restoreHub = configureMock(mock.url);
    ({ runId } = await startTestRun());
  });

  afterAll(async () => {
    restoreHub();
    await mock.close();
    files.remove();
    await setSetting('SCRIPTED', 'true');
  });

  it('answers accruals call 3 with an error status and no completion (F-10 AC-33, R7)', () => {
    const third = mock.answers.filter((answer) => answer.status !== 200);
    expect(third).toHaveLength(1);
    expect(third[0]?.status).toBe(404);
    expect(asAnswer(third[0]?.body).final_result).toBeUndefined();
  });

  it('ends step 2 FAILED with an activity entry that the model call failed (F-10 AC-33, R7)', async () => {
    expect(await stepStatus(runId, 2)).toBe('FAILED');
    const failed = (await failedActivities(runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect(hasTextOf(failed, 'model.callFailed')).toBe(true);
  });

  it('posts nothing and proposes nothing from the unanswered call (F-10 AC-33, R7)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('still ends step 1 DONE (F-10 AC-33)', async () => {
    expect(await stepStatus(runId, 1)).toBe('DONE');
  });
});
