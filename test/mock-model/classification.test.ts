import type { MockModel } from '../../mock-model/server';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import type { ClassificationRequest, MessageIntent, ModelCallKey } from '../../srv/ports/model.port';
import { CLOSE_PHRASINGS, OUT_OF_SCOPE_PHRASINGS, STORYLINE_GOAL } from '../fixtures/classification-phrasings';
import { readMessageExamples } from '../helpers/conversation';
import {
  FORBIDDEN_FIGURES,
  MOCK_CONFIG,
  delayOf,
  modelContentOf,
  sleepRecorder,
  startMock,
  toolInputsOf,
  usageOfAnswer,
} from '../helpers/mock-model';
import { MESSAGE_INTENTS } from '../helpers/scripted-model';

/**
 * INT-01 on the local mock model service (plan task 7; Q4, D7, D10): the mock recognises the classification request
 * by its tool set [classifyMessage], answers with the intent of the nearest stored example from the same list as the
 * replay adapter, reports fixed tokens, and arms failures at key CONVERSATION/1/1. Every request goes through the live
 * adapter to a mock the test starts on 127.0.0.1 (TEST-04).
 */
const KEY: ModelCallKey = { consumer: 'CONVERSATION', stepSeqNo: 1, callNo: 1 };
const ALL_PHRASINGS = [...CLOSE_PHRASINGS.map((phrasing) => phrasing.text), ...OUT_OF_SCOPE_PHRASINGS];

function classification(text: string): ClassificationRequest {
  return { key: KEY, text, intents: [...MESSAGE_INTENTS], signal: new AbortController().signal };
}

function liveOn(mock: MockModel): OrchestrationModelAdapter {
  return new OrchestrationModelAdapter({ ...MOCK_CONFIG }, { url: mock.url });
}

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('mock model service: the classification test set through the live adapter (INT-01 AC-27, D7)', () => {
  let mock: MockModel;
  const live: Record<string, MessageIntent | undefined> = {};
  const scripted: Record<string, MessageIntent | undefined> = {};

  beforeAll(async () => {
    mock = await startMock({ port: 0 });
    const adapter = liveOn(mock);
    const replay = new ReplayModelAdapter();
    for (const text of ALL_PHRASINGS) {
      live[text] = await adapter.classify(classification(text)).then(
        (response) => response.value,
        () => undefined,
      );
      scripted[text] = await replay.classify(classification(text)).then(
        (response) => response.value,
        () => undefined,
      );
    }
  });

  afterAll(async () => {
    await mock.close();
  });

  it.each(CLOSE_PHRASINGS.map((phrasing) => phrasing.text))(
    'classifies the close phrasing "%s" as START_CLOSE_RUN on the mock path (INT-01 AC-27, T8)',
    (text) => {
      expect(live[text]).toBe('START_CLOSE_RUN');
    },
  );

  it.each(OUT_OF_SCOPE_PHRASINGS)('classifies "%s" as OUT_OF_SCOPE on the mock path (INT-01 AC-27, AC-12, T8)', (text) => {
    expect(live[text]).toBe('OUT_OF_SCOPE');
  });

  it('gives every phrasing the same intent on the mock path as in scripted mode (INT-01 AC-27, G7, D7)', () => {
    expect(ALL_PHRASINGS.filter((text) => live[text] === undefined || live[text] !== scripted[text])).toEqual([]);
  });

  it('answers every classification request under key CONVERSATION/1/1 with status 200 (INT-01 AC-5)', () => {
    expect([mock.answers.length, mock.answers.every((answer) => answer.key === 'CONVERSATION/1/1' && answer.status === 200)]).toEqual([
      ALL_PHRASINGS.length,
      true,
    ]);
  });

  it('answers with exactly one classifyMessage call whose only argument is the intent (INT-01 AC-29, Q2, R4)', () => {
    expect(mock.answers.map((answer) => [answer.status, toolInputsOf(answer.body).map((input) => Object.keys(input))])).toEqual(
      ALL_PHRASINGS.map(() => [200, [['intent']]]),
    );
  });

  it('puts no digit into the model content of any classification reply: no amount, account, document number, date, company code or period (INT-01 AC-29, R4)', () => {
    const answered = mock.answers.filter((answer) => answer.status === 200);
    const content = answered.map((answer) => modelContentOf(answer.body)).join('\n');
    expect([answered.length, /\d/.test(content), FORBIDDEN_FIGURES.filter((figure) => content.includes(figure))]).toEqual([
      ALL_PHRASINGS.length,
      false,
      [],
    ]);
  });

  it('reports the token counts stored with the example list, as the replay adapter does (INT-01 AC-5, D10, R13)', () => {
    const { tokens } = readMessageExamples();
    expect(mock.answers.map((answer) => usageOfAnswer(answer.body))).toEqual(ALL_PHRASINGS.map(() => tokens));
  });
});

describe('mock model service: the storyline goal (INT-01 AC-5)', () => {
  it('classifies the storyline goal as START_CLOSE_RUN with the stored tokens (INT-01 AC-5, R13)', async () => {
    const mock = await startMock({ port: 0 });
    try {
      const { tokens } = readMessageExamples();
      expect(await liveOn(mock).classify(classification(STORYLINE_GOAL))).toEqual({ value: 'START_CLOSE_RUN', ...tokens });
    } finally {
      await mock.close();
    }
  });

  it('waits the classification delay with delays on, below 10 seconds (INT-01 AC-5, AC-31, G1)', async () => {
    const recorder = sleepRecorder();
    const mock = await startMock({ port: 0, delays: true, sleep: recorder.sleep });
    try {
      await liveOn(mock).classify(classification(STORYLINE_GOAL));
      const delay = delayOf(mock.answers[0] ?? { key: '', status: 0, body: undefined, delayMs: 0 }) ?? 0;
      expect([delay > 0, delay < 10_000]).toEqual([true, true]);
    } finally {
      await mock.close();
    }
  });
});

describe('mock model service: armed failures of the classification at CONVERSATION/1/1 (INT-01 plan task 7; R7)', () => {
  it('answers scenario server-error-conversation-1-1 with 500 once, and the live adapter rejects it naming 500 (INT-01 AC-16, R7)', async () => {
    const mock = await startMock({ port: 0, scenario: 'server-error-conversation-1-1' });
    try {
      const failure = await failureOf(liveOn(mock).classify(classification(STORYLINE_GOAL)));
      expect([failure, mock.answers.map((answer) => [answer.key, answer.status])]).toMatchObject([
        { text: { key: 'model.callFailed', args: ['500'] } },
        [['CONVERSATION/1/1', 500]],
      ]);
    } finally {
      await mock.close();
    }
  });

  it('waits 16,000 ms before the reply in scenario slow-reply-conversation-1-1 (INT-01 AC-17, R7)', async () => {
    const recorder = sleepRecorder();
    const mock = await startMock({ port: 0, scenario: 'slow-reply-conversation-1-1', sleep: recorder.sleep });
    try {
      await failureOf(liveOn(mock).classify(classification(STORYLINE_GOAL)));
      expect(recorder.calls).toEqual([16_000]);
    } finally {
      await mock.close();
    }
  });

  it('answers scenario malformed-reply-conversation-1-1 with a reply the live adapter rejects as invalid (INT-01 AC-18, R7)', async () => {
    const mock = await startMock({ port: 0, scenario: 'malformed-reply-conversation-1-1' });
    try {
      const failure = await failureOf(liveOn(mock).classify(classification(STORYLINE_GOAL)));
      expect([failure, mock.answers.map((answer) => answer.key)]).toMatchObject([
        { text: { key: 'model.answerInvalid' } },
        ['CONVERSATION/1/1'],
      ]);
    } finally {
      await mock.close();
    }
  });

  it('answers the classification normally when another key is armed (INT-01 AC-5)', async () => {
    const mock = await startMock({ port: 0, scenario: 'server-error-accruals-2-2' });
    try {
      expect((await liveOn(mock).classify(classification(STORYLINE_GOAL))).value).toBe('START_CLOSE_RUN');
    } finally {
      await mock.close();
    }
  });
});
