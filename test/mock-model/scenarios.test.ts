import { execFile } from 'node:child_process';
import path from 'node:path';
import type { MockModel } from '../../mock-model/server';
import type { DirectAnswer } from '../helpers/mock-model';
import {
  MOCK_RUN_KEYS,
  asAnswer,
  sendCompletion,
  sleepRecorder,
  startMock,
  startRefusal,
  toolInputsOf,
  writeScenariosFile,
} from '../helpers/mock-model';
import { ROOT } from '../helpers/model';

/**
 * F-11 tests of the failure scenarios of the mock model service: a scenario named at start arms one failure per call
 * key (Q2); the armed key gets the failure answer of the plan contract, every other key its normal answer; an invalid
 * scenario stops the mock from starting (AC-21). Every mock is started and stopped by the test (AC-25).
 */

/** The answers of the six storyline keys from a mock without a scenario, for comparison. */
async function normalAnswers(): Promise<Record<string, DirectAnswer>> {
  const mock = await startMock({ port: 0 });
  try {
    const answers: Record<string, DirectAnswer> = {};
    for (const key of MOCK_RUN_KEYS) {
      answers[key] = await sendCompletion(mock.url, key);
    }
    return answers;
  } finally {
    await mock.close();
  }
}

/** Starts a mock with a scenario, sends every storyline key once, and stops it. */
async function scenarioAnswers(scenario: string): Promise<{ answers: Record<string, DirectAnswer>; sleeps: number[]; mock: MockModel }> {
  const recorder = sleepRecorder();
  const mock = await startMock({ port: 0, scenario, sleep: recorder.sleep });
  try {
    const answers: Record<string, DirectAnswer> = {};
    for (const key of MOCK_RUN_KEYS) {
      answers[key] = await sendCompletion(mock.url, key);
    }
    return { answers, sleeps: recorder.calls, mock };
  } finally {
    await mock.close();
  }
}

function errorOf(answer: DirectAnswer | undefined): { code?: unknown; message?: unknown; location?: unknown } {
  return asAnswer(answer?.body).error ?? {};
}

function choiceOf(
  answer: DirectAnswer | undefined,
): NonNullable<NonNullable<ReturnType<typeof asAnswer>['final_result']>['choices']>[number] | undefined {
  return asAnswer(answer?.body).final_result?.choices?.[0];
}

let normal: Record<string, DirectAnswer>;

beforeAll(async () => {
  normal = await normalAnswers();
});

describe.each([
  ['server-error-accruals-2-2', 'ACCRUALS/2/2'],
  ['rate-limit-advisor-1-1', 'CLOSING_ADVISOR/1/1'],
  ['input-filter-accruals-2-1', 'ACCRUALS/2/1'],
  ['output-filter-accruals-2-1', 'ACCRUALS/2/1'],
  ['malformed-reply-accruals-2-3', 'ACCRUALS/2/3'],
  ['figure-in-tool-call-accruals-2-3', 'ACCRUALS/2/3'],
])('mock model service with scenario %s armed at %s', (scenario, armedKey) => {
  let answers: Record<string, DirectAnswer>;

  beforeAll(async () => {
    ({ answers } = await scenarioAnswers(scenario));
  });

  it('changes the answer of the armed key (F-11 AC-13 to AC-19, R7)', () => {
    expect(answers[armedKey]?.text).not.toBe(normal[armedKey]?.text);
  });

  it('answers every other key with the same body as without a scenario (F-11 AC-20)', () => {
    for (const key of MOCK_RUN_KEYS.filter((other) => other !== armedKey)) {
      expect([key, answers[key]?.status, answers[key]?.text]).toEqual([key, normal[key]?.status, normal[key]?.text]);
    }
  });
});

describe('mock model service: the failure answers of the armed key (F-11 AC-13 to AC-19, AC-29)', () => {
  it('answers a SERVER_ERROR with 500 and location LLM Module (F-11 AC-13, AC-29, R7)', async () => {
    const answer = (await scenarioAnswers('server-error-accruals-2-2')).answers['ACCRUALS/2/2'];
    expect([answer?.status, errorOf(answer).location]).toEqual([500, 'LLM Module']);
  });

  it('answers a SERVER_ERROR with no completion (F-11 AC-13, R7)', async () => {
    const answer = (await scenarioAnswers('server-error-accruals-2-2')).answers['ACCRUALS/2/2'];
    expect(asAnswer(answer?.body).final_result).toBeUndefined();
  });

  it('records the armed failure under its call key in answers, once (F-11 AC-13, R7)', async () => {
    const { mock } = await scenarioAnswers('server-error-accruals-2-2');
    expect(mock.answers.filter((entry) => entry.key === 'ACCRUALS/2/2').map((entry) => entry.status)).toEqual([500]);
  });

  it('answers a RATE_LIMIT with 429 (F-11 AC-14, AC-29, R7)', async () => {
    expect((await scenarioAnswers('rate-limit-advisor-1-1')).answers['CLOSING_ADVISOR/1/1']?.status).toBe(429);
  });

  it('answers an INPUT_FILTER with 400 and location Filtering Module - Input Filter (F-11 AC-16, AC-29, R7)', async () => {
    const answer = (await scenarioAnswers('input-filter-accruals-2-1')).answers['ACCRUALS/2/1'];
    expect([answer?.status, errorOf(answer).location]).toEqual([400, 'Filtering Module - Input Filter']);
  });

  it('answers an OUTPUT_FILTER with 200, finish reason content_filter, empty content and no tool calls (F-11 AC-17, AC-29, R7)', async () => {
    const answer = (await scenarioAnswers('output-filter-accruals-2-1')).answers['ACCRUALS/2/1'];
    const choice = choiceOf(answer);
    expect([answer?.status, choice?.finish_reason, choice?.message?.content, choice?.message?.tool_calls ?? []]).toEqual([
      200,
      'content_filter',
      '',
      [],
    ]);
  });

  it('reports the usage of the key in an OUTPUT_FILTER answer: 820 input and 22 output tokens (F-11 AC-17, R13)', async () => {
    const usage = asAnswer((await scenarioAnswers('output-filter-accruals-2-1')).answers['ACCRUALS/2/1']?.body).final_result?.usage;
    expect([usage?.prompt_tokens, usage?.completion_tokens]).toEqual([820, 22]);
  });

  it('answers a MALFORMED_REPLY with 200 and the arguments "{" for the first tool call (F-11 AC-18, R7)', async () => {
    const answer = (await scenarioAnswers('malformed-reply-accruals-2-3')).answers['ACCRUALS/2/3'];
    expect([answer?.status, choiceOf(answer)?.message?.tool_calls?.[0]?.function.arguments]).toEqual([200, '{']);
  });

  it('answers a FIGURE_IN_TOOL_CALL with the amount 48000.00 added to the first requestPosting input (F-11 AC-19, R4)', async () => {
    const answer = (await scenarioAnswers('figure-in-tool-call-accruals-2-3')).answers['ACCRUALS/2/3'];
    const first = choiceOf(answer)?.message?.tool_calls?.findIndex((call) => call.function.name === 'requestPosting') ?? -1;
    expect(toolInputsOf(answer?.body)[first]).toMatchObject({ amount: '48000.00' });
  });

  it('adds the amount 48000.00 to no other tool input of a FIGURE_IN_TOOL_CALL answer (F-11 AC-19, R4)', async () => {
    const inputs = toolInputsOf((await scenarioAnswers('figure-in-tool-call-accruals-2-3')).answers['ACCRUALS/2/3']?.body);
    expect(inputs.filter((input) => 'amount' in input)).toHaveLength(1);
  });

  it('answers a SLOW_REPLY after the delay of the scenario, 16,000 ms, even with delays off (F-11 AC-15, R7)', async () => {
    const { answers, sleeps } = await scenarioAnswers('slow-reply-advisor-1-1');
    expect([sleeps, answers['CLOSING_ADVISOR/1/1']?.text]).toEqual([[16000], normal['CLOSING_ADVISOR/1/1']?.text]);
  });

  it('gives the armed key the same answer when it is sent twice (F-11 AC-20)', async () => {
    const first = (await scenarioAnswers('server-error-accruals-2-2')).answers['ACCRUALS/2/2'];
    const second = (await scenarioAnswers('server-error-accruals-2-2')).answers['ACCRUALS/2/2'];
    expect([second?.status, second?.text]).toEqual([first?.status, first?.text]);
  });
});

describe('mock model service: an invalid scenario stops the start (F-11 AC-21)', () => {
  it('refuses an unknown scenario name and lists the known names (F-11 AC-21)', async () => {
    const refusal = await startRefusal({ port: 0, scenario: 'no-such-scenario' });
    expect(refusal?.message ?? 'the mock started').toMatch(/no-such-scenario/);
    expect(refusal?.message ?? 'the mock started').toMatch(/server-error-accruals-2-2/);
  });

  it.each([
    ['an unknown failure kind EXPLODE', { key: 'ACCRUALS/2/2', failure: 'EXPLODE' }, /EXPLODE/],
    ['a key that is not a call key, ACCRUALS-2-2', { key: 'ACCRUALS-2-2', failure: 'SERVER_ERROR' }, /ACCRUALS-2-2/],
    ['a key with no stored reply, ACCRUALS/2/9', { key: 'ACCRUALS/2/9', failure: 'SERVER_ERROR' }, /ACCRUALS\/2\/9/],
    [
      'a SLOW_REPLY of 9,000 ms, not slower than the 15-second limit',
      { key: 'CLOSING_ADVISOR/1/1', failure: 'SLOW_REPLY', delayMs: 9000 },
      /9000|15/,
    ],
    ['a FIGURE_IN_TOOL_CALL without addInput', { key: 'ACCRUALS/2/3', failure: 'FIGURE_IN_TOOL_CALL' }, /addInput/],
  ])('refuses a scenario with %s, naming the problem (F-11 AC-21)', async (_label, entry, problem) => {
    const file = writeScenariosFile({ broken: [entry] });
    try {
      const refusal = await startRefusal({ port: 0, scenariosFile: file.file, scenario: 'broken' });
      expect(refusal?.message ?? 'the mock started').toMatch(problem);
    } finally {
      file.remove();
    }
  });

  it('ends main.ts with exit code 1 and a plain message for --scenario no-such-scenario (F-11 AC-21)', async () => {
    const outcome = await new Promise<{ code: number | null; output: string }>((resolve) => {
      execFile(
        process.execPath,
        ['--import', 'tsx', path.join('mock-model', 'main.ts'), '--port', '0', '--scenario', 'no-such-scenario'],
        { cwd: ROOT, timeout: 20_000 },
        (error, stdout, stderr) => {
          const code = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
          resolve({ code, output: `${stdout}${stderr}` });
        },
      );
    });
    expect([outcome.code, /no-such-scenario/.test(outcome.output)]).toEqual([1, true]);
  });
});
