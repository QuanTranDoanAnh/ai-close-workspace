import cds from '@sap/cds';
import type { MockModel, MockModelAnswer } from '../../mock-model/server';
import {
  STORYLINE_DOCUMENTS,
  documentsOfRun,
  journalOfRun,
  pendingProposals,
  stepStatuses,
  startTestRun,
  usageOf,
} from '../helpers/agent-run';
import { proposalsOf, setSetting } from '../helpers/close-run';
import {
  MOCK_RUN_KEYS,
  MOCK_USAGE,
  asAnswer,
  configureMock,
  dataDelays,
  delayOf,
  sleepRecorder,
  spyOnReplay,
  startMock,
  usageOfAnswer,
} from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';

const test = cds.test(ROOT);

/**
 * F-11 end-to-end tests of the storyline through the live adapter on the mock model service with its delays on
 * (Q3, Q4): the storyline outcome holds, each reply waits the delay of its key, the token counts are those the mock
 * reported, and a second run gives the same. Delays are observed through a recording `sleep` (AC-25).
 */

interface LatencyRun {
  mock: MockModel;
  sleeps: number[];
  runId: string;
  replayCalls: number;
  usage: Row[];
  documents: string[];
  statuses: string[];
  proposals: { amount: number; reasonCode: unknown; isAnomaly: boolean }[];
  postedAt25000: number[];
}

async function runWithDelays(delays: boolean): Promise<LatencyRun> {
  await test.data.reset();
  await setSetting('SCRIPTED', 'false');
  const recorder = sleepRecorder();
  const mock = await startMock({ port: 0, delays, sleep: recorder.sleep });
  const restoreHub = configureMock(mock.url);
  const replay = spyOnReplay();
  try {
    const { runId } = await startTestRun();
    const lines = (await journalOfRun(runId)).filter((line) => line.reference === '4500001001');
    return {
      mock,
      sleeps: recorder.calls,
      runId,
      replayCalls: replay.calls(),
      usage: await usageOf(runId),
      documents: await documentsOfRun(runId),
      statuses: await stepStatuses(runId),
      proposals: (await pendingProposals(runId)).map((row) => ({
        amount: cents(row.amount),
        reasonCode: row.reasonCode,
        isAnomaly: Boolean(row.isAnomaly),
      })),
      postedAt25000: lines.map((line) => cents(line.debit) + cents(line.credit)),
    };
  } finally {
    jest.restoreAllMocks();
    restoreHub();
    await mock.close();
    await setSetting('SCRIPTED', 'true');
  }
}

function usageTable(rows: Row[]): Record<string, { calls: number; inputTokens: number; outputTokens: number }> {
  return Object.fromEntries(
    rows.map((row) => [
      String(row.consumer),
      { calls: Number(row.calls), inputTokens: Number(row.inputTokens), outputTokens: Number(row.outputTokens) },
    ]),
  );
}

function bodyByKey(answers: readonly MockModelAnswer[]): Record<string, unknown> {
  return Object.fromEntries(answers.map((answer) => [answer.key, answer.body]));
}

function delayByKey(answers: readonly MockModelAnswer[]): Record<string, number | undefined> {
  return Object.fromEntries(answers.map((answer) => [answer.key, delayOf(answer)]));
}

describe('mock model run with delays on, twice on a freshly loaded seed (architecture 12; F-11 AC-4, AC-6, AC-8)', () => {
  let first: LatencyRun;
  let second: LatencyRun;

  beforeAll(async () => {
    first = await runWithDelays(true);
    second = await runWithDelays(true);
  });

  it('reaches the storyline outcome: step 1 DONE, step 2 NEEDS_DECISION, documents 0100000001 to 0100000007 (F-11 AC-4, R1)', () => {
    expect([first.statuses, first.documents]).toEqual([
      ['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'],
      STORYLINE_DOCUMENTS,
    ]);
  });

  it('posts receipt 4500001001 at 25,000.00 EUR without approval, at the limit (F-11 AC-4, R1)', () => {
    expect(first.postedAt25000).toEqual([2500000, 2500000]);
  });

  it('holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly (F-11 AC-4, R1, R13)', () => {
    expect(first.proposals).toEqual([{ amount: 4820000, reasonCode: 'OVER_LIMIT', isAnomaly: true }]);
  });

  it('answers every model call from the mock, the six keys, without the replay adapter (F-11 AC-4)', () => {
    expect([[...first.mock.answers.map((answer) => answer.key)].sort(), first.replayCalls]).toEqual([[...MOCK_RUN_KEYS].sort(), 0]);
  });

  it('waits before each reply exactly the delay of its key (F-11 AC-4)', () => {
    const delays = dataDelays();
    expect([...first.sleeps].sort((a, b) => a - b)).toEqual(MOCK_RUN_KEYS.map((key) => delays[key]).sort((a, b) => Number(a) - Number(b)));
  });

  it('records for each answer the delay of its key, each under 15 seconds (F-11 AC-4, R7)', () => {
    const delays = dataDelays();
    expect(first.mock.answers.map((answer) => [answer.key, delayOf(answer)])).toEqual(
      first.mock.answers.map((answer) => [answer.key, delays[answer.key]]),
    );
    expect(first.mock.answers.filter((answer) => !((delayOf(answer) ?? Infinity) < 15000))).toEqual([]);
  });

  it('reports in every reply integer input, output and total tokens greater than 0, total = input + output (F-11 AC-8, R13)', () => {
    for (const answer of first.mock.answers) {
      const usage = asAnswer(answer.body).final_result?.usage;
      const [input, output, total] = [usage?.prompt_tokens, usage?.completion_tokens, usage?.total_tokens].map(Number);
      expect([answer.key, [input, output, total].every((value) => Number.isInteger(value) && Number(value) > 0), total]).toEqual([
        answer.key,
        true,
        Number(input) + Number(output),
      ]);
    }
  });

  it('counts CLOSING_ADVISOR 2 / 1,550 / 24 and ACCRUALS 4 / 8,860 / 467 (F-11 AC-8, R13)', () => {
    expect(usageTable(first.usage)).toEqual(MOCK_USAGE);
  });

  it('counts exactly the sums the mock reported per consumer (F-11 AC-8, R13)', () => {
    const reported: Record<string, { calls: number; inputTokens: number; outputTokens: number }> = {};
    for (const answer of first.mock.answers.filter((entry) => entry.status === 200)) {
      const consumer = answer.key.split('/')[0] ?? '';
      const tokens = usageOfAnswer(answer.body);
      const sum = (reported[consumer] ??= { calls: 0, inputTokens: 0, outputTokens: 0 });
      sum.calls += 1;
      sum.inputTokens += tokens.inputTokens;
      sum.outputTokens += tokens.outputTokens;
    }
    expect(usageTable(first.usage)).toEqual(reported);
  });

  it('gives the second run the same reply body per key (F-11 AC-6)', () => {
    expect(bodyByKey(second.mock.answers)).toEqual(bodyByKey(first.mock.answers));
  });

  it('gives the second run the same delay per key (F-11 AC-6)', () => {
    expect([delayByKey(second.mock.answers), Object.values(delayByKey(first.mock.answers)).every((delay) => delay !== undefined)]).toEqual([
      delayByKey(first.mock.answers),
      true,
    ]);
  });

  it('gives the second run the same token counts and the same storyline outcome, document numbers included (F-11 AC-6, R1, R13)', () => {
    expect([usageTable(second.usage), second.documents, second.statuses, second.proposals]).toEqual([
      usageTable(first.usage),
      first.documents,
      first.statuses,
      first.proposals,
    ]);
  });
});

describe('mock model run with delays off (F-11 AC-7)', () => {
  let run: LatencyRun;

  beforeAll(async () => {
    run = await runWithDelays(false);
  });

  it('waits for no delay: the mock never calls sleep (F-11 AC-7)', () => {
    expect(run.sleeps).toEqual([]);
  });

  it('records the delay 0 for every answer (F-11 AC-7)', () => {
    expect(run.mock.answers.map(delayOf)).toEqual(MOCK_RUN_KEYS.map(() => 0));
  });

  it('still reaches the storyline outcome with the 48,200.00 EUR proposal (F-11 AC-7, R1)', async () => {
    expect([run.documents, (await proposalsOf(run.runId)).map((row) => cents(row.amount))]).toEqual([STORYLINE_DOCUMENTS, [4820000]]);
  });
});
