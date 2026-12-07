import cds from '@sap/cds';
import type { MockModel } from '../../mock-model/server';
import { AC12_PHRASINGS, GOAL_WITH_PERSONAL_DATA, STORYLINE_GOAL, TYPED_EMAIL, TYPED_PHONE } from '../fixtures/classification-phrasings';
import { renderText } from '../fixtures/seed-files';
import { advanceTime, textPattern, useFakeClock } from '../helpers/agent-run';
import { setSetting } from '../helpers/close-run';
import type { SendResult } from '../helpers/conversation';
import {
  EMAIL_PATTERN,
  TIMESTAMP_PATTERN,
  UUID_PATTERN,
  onlyNewRun,
  runIds,
  sendMessage,
  startFootprint,
  threadOf,
  usageSnapshot,
  waitForAgentWork,
  waitForNewRuns,
} from '../helpers/conversation';
import { unusedLocalUrl } from '../helpers/http-stand-in';
import { stringsOf, toolNamesOf } from '../helpers/hub-stand-in';
import type { RecordingProxy } from '../helpers/mock-model';
import { configureMock, spyOnReplay, startMock, startRecordingProxy, usageOfAnswer } from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);
const { POST } = test;

/**
 * INT-01 on the mock path (spec preamble): SCRIPTED false, the local mock model service on 127.0.0.1 with deployment
 * mock-deployment, resource group default and model mock-model. The classification goes through the live adapter;
 * failures armed at CONVERSATION/1/1 give a reply that the message could not be processed, with the per-cause text
 * of D2, start nothing and are not counted (R7; D1: req.reject with status). No live system (TEST-04).
 */

type Footprint = Awaited<ReturnType<typeof startFootprint>>;

interface MockSend {
  mock: MockModel;
  result: SendResult;
  before: Footprint;
  after: Footprint;
  usageBefore: string;
  usageAfter: string;
  replayCalls: number;
}

/** Sends `text` with no run selected on the mock path; the mock is started with `options` and closed afterwards. */
async function sendOnMock(text: string, options: { scenario?: string; delays?: boolean } = {}): Promise<MockSend> {
  await test.data.reset();
  await setSetting('SCRIPTED', 'false');
  const mock = await startMock({ port: 0, ...options });
  const restoreHub = configureMock(mock.url);
  const replay = spyOnReplay();
  try {
    const ids = await runIds();
    const before = await startFootprint();
    const usageBefore = await usageSnapshot();
    const result = await sendMessage(POST, text);
    await waitForNewRuns(ids);
    return {
      mock,
      result,
      before,
      after: await startFootprint(),
      usageBefore,
      usageAfter: await usageSnapshot(),
      replayCalls: replay.calls(),
    };
  } finally {
    jest.restoreAllMocks();
    restoreHub();
    await mock.close();
    await setSetting('SCRIPTED', 'true');
  }
}

function conversationAnswers(mock: MockModel): { key: string; status: number; body: unknown }[] {
  return mock.answers.filter((answer) => answer.key.startsWith('CONVERSATION/'));
}

afterEach(() => {
  jest.useRealTimers();
});

describe('sendMessage on the mock path with delay on: the storyline goal (INT-01 AC-5, G1, G7)', () => {
  let sent: MockSend;
  let run: Row;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    const mock = await startMock({ port: 0, delays: true });
    const restoreHub = configureMock(mock.url);
    const replay = spyOnReplay();
    try {
      const ids = await runIds();
      const before = await startFootprint();
      const usageBefore = await usageSnapshot();
      const result = await sendMessage(POST, STORYLINE_GOAL);
      run = await onlyNewRun(ids);
      await waitForAgentWork(String(run.ID), 60_000);
      sent = {
        mock,
        result,
        before,
        after: await startFootprint(),
        usageBefore,
        usageAfter: await usageSnapshot(),
        replayCalls: replay.calls(),
      };
    } finally {
      jest.restoreAllMocks();
      restoreHub();
      await mock.close();
      await setSetting('SCRIPTED', 'true');
    }
  }, 120_000);

  it('answers within 10 seconds of submitting (INT-01 AC-5, G1)', () => {
    expect([sent.result.status, sent.result.durationMs < 10_000]).toEqual([200, true]);
  });

  it('starts the run of 1010, 10/2026 titled "Close October 2026 for company code 1010" (INT-01 AC-5, AC-4)', () => {
    expect([run.companyCode, run.fiscalPeriod, run.title]).toEqual(['1010', '10/2026', 'Close October 2026 for company code 1010']);
  });

  it('stores the two first messages of the thread (INT-01 AC-5, AC-6)', async () => {
    expect((await threadOf(String(run.ID))).map((message) => [message.seqNo, message.role])).toEqual([
      [1, 'USER'],
      [2, 'ASSISTANT'],
    ]);
  });

  it('sends the classification request to the mock model service, answered 200 under CONVERSATION/1/1 (INT-01 AC-5)', () => {
    expect(conversationAnswers(sent.mock).map((answer) => [answer.key, answer.status])).toEqual([['CONVERSATION/1/1', 200]]);
  });

  it('never calls the replay adapter (INT-01 AC-5, AD-15)', () => {
    expect(sent.replayCalls).toBe(0);
  });

  it('counts a CONVERSATION row of the new run with the calls and tokens the mock reported (INT-01 AC-5, R13)', async () => {
    const answers = conversationAnswers(sent.mock).filter((answer) => answer.status === 200);
    const reported = answers.map((answer) => usageOfAnswer(answer.body));
    const expected = {
      calls: answers.length,
      inputTokens: reported.reduce((sum, tokens) => sum + tokens.inputTokens, 0),
      outputTokens: reported.reduce((sum, tokens) => sum + tokens.outputTokens, 0),
    };
    const rows = await readRows('closeworkspace.ModelUsageStats', { run_ID: run.ID, consumer: 'CONVERSATION' });
    expect(
      rows.map((row) => ({ calls: Number(row.calls), inputTokens: Number(row.inputTokens), outputTokens: Number(row.outputTokens) })),
    ).toEqual([expected]);
  });

  it('reaches WAITING_FOR_DECISION through the mock (INT-01 AC-7, R1)', async () => {
    expect((await readRows('closeworkspace.Runs', { ID: run.ID }))[0]?.status).toBe('WAITING_FOR_DECISION');
  });
});

describe.each(AC12_PHRASINGS)('sendMessage on the mock path: "%s" (INT-01 AC-12, T8)', (text) => {
  let sent: MockSend;

  beforeAll(async () => {
    sent = await sendOnMock(text);
  });

  it('replies that this is not part of the prototype (INT-01 AC-12)', () => {
    expect([sent.result.status, sent.result.data.text]).toEqual([200, renderText({ key: 'conversation.outOfScope', args: [] })]);
  });

  it('starts nothing (INT-01 AC-12)', () => {
    expect([sent.result.status, sent.after]).toEqual([200, sent.before]);
  });

  it('classified the message on the mock: one CONVERSATION/1/1 answer (INT-01 AC-12, AC-5)', () => {
    expect(conversationAnswers(sent.mock).map((answer) => answer.status)).toEqual([200]);
  });
});

describe('sendMessage on the mock path with a server error armed for the classification (scenario server-error-conversation-1-1; INT-01 AC-16, R7)', () => {
  let sent: MockSend;

  beforeAll(async () => {
    sent = await sendOnMock(STORYLINE_GOAL, { scenario: 'server-error-conversation-1-1' });
  });

  it('sends exactly one request for it, answered 500: no retry (INT-01 AC-16, R7)', () => {
    expect(conversationAnswers(sent.mock).map((answer) => [answer.key, answer.status])).toEqual([['CONVERSATION/1/1', 500]]);
  });

  it('refuses with 502 and says the message could not be processed because the model call failed (INT-01 AC-16, D1, D2, R7)', () => {
    expect([sent.result.status, textPattern('conversation.failed.callFailed').test(sent.result.message)]).toEqual([502, true]);
  });

  it('starts nothing (INT-01 AC-16, R7)', () => {
    expect([sent.result.status, sent.after]).toEqual([502, sent.before]);
  });

  it('counts nothing: the failed call is not counted (INT-01 AC-16, R7, R13)', () => {
    expect([sent.result.status, sent.usageAfter]).toEqual([502, sent.usageBefore]);
  });

  it('does not fall back to the replay adapter (INT-01 AC-16, R7)', () => {
    expect([sent.result.status, sent.replayCalls]).toEqual([502, 0]);
  });
});

describe('sendMessage on the mock path with a 16-second reply armed for the classification (scenario slow-reply-conversation-1-1; INT-01 AC-17, R7)', () => {
  let result: SendResult;
  let pendingAt14s: boolean;
  let before: Footprint;
  let after: Footprint;
  let mock: MockModel;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    // The mock sleeps on the (fake) timers; the slow reply starts its sleep once the classification request reached it.
    let slowReplyPending = false;
    const sleep = (ms: number): Promise<void> => {
      if (ms >= 15_000) {
        slowReplyPending = true;
      }
      return new Promise<void>((resolve) => setTimeout(resolve, ms));
    };
    mock = await startMock({ port: 0, scenario: 'slow-reply-conversation-1-1', sleep });
    const restoreHub = configureMock(mock.url);
    try {
      before = await startFootprint();
      useFakeClock();
      let done = false;
      const pending = sendMessage(POST, STORYLINE_GOAL).then((answer) => {
        done = true;
        return answer;
      });
      // The fake clock moves the 15-second limit and the 16-second reply only once both have started: wait until the
      // request has passed the readiness check and reached the mock's slow reply before advancing.
      for (let round = 0; round < 10_000 && !slowReplyPending && !done; round += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      expect(slowReplyPending).toBe(true);
      await advanceTime(14_000);
      pendingAt14s = !done;
      await advanceTime(2_000);
      jest.useRealTimers();
      result = await pending;
      after = await startFootprint();
    } finally {
      jest.useRealTimers();
      restoreHub();
      await mock.close();
      await setSetting('SCRIPTED', 'true');
    }
  });

  it('is still waiting for the model after 14 seconds (INT-01 AC-17, R7)', () => {
    expect(pendingAt14s).toBe(true);
  });

  it('cancels the call at 15 seconds and refuses with 504, saying the model did not answer in time (INT-01 AC-17, D1, D2, R7)', () => {
    expect([result.status, textPattern('conversation.failed.timeout').test(result.message)]).toEqual([504, true]);
  });

  it('starts nothing (INT-01 AC-17, R7)', () => {
    expect([result.status, after]).toEqual([504, before]);
  });
});

describe('sendMessage on the mock path with a malformed classification reply (scenario malformed-reply-conversation-1-1; INT-01 AC-18, R7)', () => {
  let sent: MockSend;

  beforeAll(async () => {
    sent = await sendOnMock(STORYLINE_GOAL, { scenario: 'malformed-reply-conversation-1-1' });
  });

  it('refuses with 502 and says the reply of the model could not be read (INT-01 AC-18, D1, D2, R7)', () => {
    expect([sent.result.status, textPattern('conversation.failed.answerInvalid').test(sent.result.message)]).toEqual([502, true]);
  });

  it('starts nothing and counts nothing (INT-01 AC-18, R7, R13)', () => {
    expect([sent.result.status, sent.after, sent.usageAfter]).toEqual([502, sent.before, sent.usageBefore]);
  });
});

describe('sendMessage on the mock path with deployment unknown-deployment configured (INT-01 AC-19, F-11 AC-9, R7)', () => {
  let result: SendResult;
  let before: Footprint;
  let after: Footprint;
  let usageBefore: string;
  let usageAfter: string;
  let mock: MockModel;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    mock = await startMock({ port: 0 });
    const restoreHub = configureMock(mock.url, { deploymentId: 'unknown-deployment' });
    try {
      before = await startFootprint();
      usageBefore = await usageSnapshot();
      result = await sendMessage(POST, STORYLINE_GOAL);
      after = await startFootprint();
      usageAfter = await usageSnapshot();
    } finally {
      restoreHub();
      await mock.close();
      await setSetting('SCRIPTED', 'true');
    }
  });

  it('refuses within 15 seconds with the F-11 status 400 and says the deployment was not found (INT-01 AC-19, D2, R7)', () => {
    expect([result.status, result.durationMs < 15_000, textPattern('conversation.failed.deploymentNotFound').test(result.message)]).toEqual(
      [400, true, true],
    );
  });

  it('names the deployment unknown-deployment (INT-01 AC-19, FD-09)', () => {
    expect([result.status, result.message.includes('unknown-deployment')]).toEqual([400, true]);
  });

  it('starts nothing and counts no completion (INT-01 AC-19, R7, R13)', () => {
    expect([result.status, after, usageAfter, mock.answers.length]).toEqual([400, before, usageBefore, 0]);
  });
});

describe('sendMessage on the mock path with no model service listening (INT-01 AC-19, F-11 AC-27, R7)', () => {
  let result: SendResult;
  let before: Footprint;
  let after: Footprint;
  let replayCalls: number;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    const restoreHub = configureMock(await unusedLocalUrl());
    const replay = spyOnReplay();
    try {
      before = await startFootprint();
      result = await sendMessage(POST, STORYLINE_GOAL);
      after = await startFootprint();
      replayCalls = replay.calls();
    } finally {
      jest.restoreAllMocks();
      restoreHub();
      await setSetting('SCRIPTED', 'true');
    }
  });

  it('refuses within 15 seconds with 503 and says the model service could not be reached (INT-01 AC-19, D1, D2, R7)', () => {
    expect([result.status, result.durationMs < 15_000, textPattern('conversation.failed.serviceUnreachable').test(result.message)]).toEqual(
      [503, true, true],
    );
  });

  it('starts nothing and does not fall back to the replay adapter (INT-01 AC-19, R7)', () => {
    expect([result.status, after, replayCalls]).toEqual([503, before, 0]);
  });
});

describe('sendMessage on the mock path with typed personal data, behind a recording proxy (INT-01 AC-28, AC-38, R8)', () => {
  let proxy: RecordingProxy;
  let mock: MockModel;
  let run: Row;
  let classificationBodies: string[];

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    mock = await startMock({ port: 0 });
    proxy = await startRecordingProxy(mock.url);
    const restoreHub = configureMock(proxy.url);
    try {
      const ids = await runIds();
      await sendMessage(POST, GOAL_WITH_PERSONAL_DATA);
      run = await onlyNewRun(ids);
      await waitForAgentWork(String(run.ID));
      classificationBodies = proxy.calls
        .filter((call) => toolNamesOf(call.body).includes('classifyMessage'))
        .map((call) => stringsOf(call.body));
    } finally {
      restoreHub();
      await proxy.close();
      await mock.close();
      await setSetting('SCRIPTED', 'true');
    }
  });

  it('starts the run of 1010, 10/2026 (INT-01 AC-38)', () => {
    expect([run.companyCode, run.fiscalPeriod]).toEqual(['1010', '10/2026']);
  });

  it('sends one classification request (INT-01 AC-38)', () => {
    expect(classificationBodies).toHaveLength(1);
  });

  it('sends neither anna.berger@example.com nor +49 30 1234567 to the model (INT-01 AC-38, R8)', () => {
    const sent = classificationBodies.join('\n');
    expect([sent.includes(TYPED_EMAIL), sent.includes(TYPED_PHONE), sent.includes('Close October for company code 1010')]).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('sends no UUID, e-mail address, time stamp, user or permission snapshot in the classification request (INT-01 AC-28, R8)', () => {
    const sent = classificationBodies.join('\n');
    expect([
      sent !== '',
      UUID_PATTERN.test(sent),
      EMAIL_PATTERN.test(sent),
      TIMESTAMP_PATTERN.test(sent),
      /controller|authSnapshot|companyCodes/.test(sent),
    ]).toEqual([true, false, false, false, false]);
  });

  it('stores the user message as typed (INT-01 AC-38, Q10)', async () => {
    expect((await threadOf(String(run.ID)))[0]?.text).toBe(GOAL_WITH_PERSONAL_DATA);
  });
});
