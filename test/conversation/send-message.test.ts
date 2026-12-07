import cds from '@sap/cds';
import type { MockModel } from '../../mock-model/server';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import type { ClassificationRequest } from '../../srv/ports/model.port';
import { GOAL_WITH_PERSONAL_DATA, STORYLINE_GOAL, TYPED_EMAIL, TYPED_PHONE } from '../fixtures/classification-phrasings';
import { renderText } from '../fixtures/seed-files';
import { stepsOf, textPattern } from '../helpers/agent-run';
import { setSetting, traceEvents } from '../helpers/close-run';
import type { SendResult } from '../helpers/conversation';
import {
  EMAIL_PATTERN,
  OCTOBER_TITLE,
  SEPTEMBER_TITLE,
  SERVICE,
  TIMESTAMP_PATTERN,
  UUID_PATTERN,
  CONTROLLER_USER,
  digitSequences,
  onlyNewRun,
  readMessageExamples,
  runIds,
  runlessConversationUsage,
  sendMessage,
  threadOf,
  waitForAgentWork,
} from '../helpers/conversation';
import { configureMock, startMock } from '../helpers/mock-model';
import { ROOT } from '../helpers/model';
import { valueOf } from '../helpers/odata';
import type { Row } from '../helpers/seed';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);
const { GET, POST } = test;

/**
 * INT-01 through the sendMessage action of WorkspaceService, scripted (SCRIPTED true, replay adapter, no model
 * service): a close request with no run selected starts a run for the values typed or defaulted, stores the first
 * two messages and answers with a template reply (Q1, Q2, Q7). In-memory SQLite with the F-02 seed (TEST-04).
 */

interface Started {
  result: SendResult;
  run: Row;
  thread: Row[];
}

/** Sends `text` with no run selected on a fresh seed and returns what it left behind; waits for the agent work. */
async function startByMessage(text: string): Promise<Started> {
  await test.data.reset();
  const before = await runIds();
  const result = await sendMessage(POST, text);
  const run = await onlyNewRun(before);
  const thread = await threadOf(String(run.ID));
  await waitForAgentWork(String(run.ID));
  return { result, run, thread };
}

function replyText(started: Started): string {
  return String(started.result.data.text ?? '');
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('sendMessage with no run selected: the storyline goal, scripted (INT-01 AC-4, AC-6, AC-8; scene 1)', () => {
  let started: Started;

  beforeAll(async () => {
    started = await startByMessage(STORYLINE_GOAL);
  });

  it('answers with status 200 within 10 seconds (INT-01 AC-4, G1)', () => {
    expect([started.result.status, started.result.durationMs < 10_000]).toEqual([200, true]);
  });

  it('starts exactly one run for company code 1010, period 10/2026, mode SIMULATED (INT-01 AC-4)', () => {
    expect([started.run.companyCode, started.run.fiscalPeriod, started.run.mode]).toEqual(['1010', '10/2026', 'SIMULATED']);
  });

  it('stores the typed text as the goal text (INT-01 AC-4)', () => {
    expect(started.run.goalText).toBe(STORYLINE_GOAL);
  });

  it('titles the run "Close October 2026 for company code 1010" (INT-01 AC-4, D9)', () => {
    expect(started.run.title).toBe(OCTOBER_TITLE);
  });

  it('lists the new run at the top of History, above "Close September 2026 for company code 1010" (INT-01 AC-4)', async () => {
    const response = await GET(`${SERVICE}/Runs?$select=ID,title&$orderby=createdAt desc`, CONTROLLER_USER);
    expect(
      valueOf<{ title: string }>(response.data)
        .slice(0, 2)
        .map((run) => run.title),
    ).toEqual([OCTOBER_TITLE, SEPTEMBER_TITLE]);
  });

  it('returns the stored seq 2 ASSISTANT message of the new run (INT-01 AC-6; plan, return value)', () => {
    expect(started.result.data).toMatchObject({ role: 'ASSISTANT', seqNo: 2, run_ID: started.run.ID });
  });

  it('stores exactly two messages in the thread of the new run (INT-01 AC-6)', () => {
    expect(started.thread.map((message) => Number(message.seqNo))).toEqual([1, 2]);
  });

  it('stores seq 1 as role USER with intent START_CLOSE_RUN and the typed text (INT-01 AC-6)', () => {
    expect(started.thread[0]).toMatchObject({ role: 'USER', intent: 'START_CLOSE_RUN', text: STORYLINE_GOAL });
  });

  it('stores seq 2 as role ASSISTANT with the returned reply (INT-01 AC-6, Q7)', () => {
    expect(started.thread[1]).toMatchObject({ role: 'ASSISTANT', text: replyText(started) });
  });

  it('writes one START_RUN event by controller with actor type HUMAN (INT-01 AC-6; architecture 9)', async () => {
    const starts = (await traceEvents(String(started.run.ID))).filter((event) => event.actionName === 'START_RUN');
    expect(starts.map((event) => [event.actor, event.actorType])).toEqual([['controller', 'HUMAN']]);
  });

  it('replies that the close of period 10/2026 for company code 1010 was started (INT-01 AC-8, Q7)', () => {
    expect(replyText(started)).toContain(renderText({ key: 'conversation.runStarted', args: ['10/2026', '1010'] }));
  });

  it('names company code 1010 and period 10/2026 in the reply, equal to the run values (INT-01 AC-8, R4)', () => {
    expect([
      replyText(started).includes(String(started.run.companyCode)),
      replyText(started).includes(String(started.run.fiscalPeriod)),
    ]).toEqual([true, true]);
  });

  it('puts no digit sequence into the reply that is not in the run data or the typed text (INT-01 AC-8, R4, R13)', () => {
    const sources = [STORYLINE_GOAL, String(started.run.companyCode), String(started.run.fiscalPeriod), String(started.run.title)].join(
      ' ',
    );
    expect(digitSequences(replyText(started)).filter((digits) => !sources.includes(digits))).toEqual([]);
  });

  it('states no assumed value when the goal names both (INT-01 AC-8, Q1)', () => {
    const assumed = ['conversation.assumedCompanyCode', 'conversation.assumedPeriod', 'conversation.assumedBoth'];
    expect(assumed.filter((key) => textPattern(key).test(replyText(started)))).toEqual([]);
  });

  it('counts the classification under the new run as consumer CONVERSATION with the stored tokens (INT-01 AC-5, Q6, D10, R13)', async () => {
    const rows = await readRows('closeworkspace.ModelUsageStats', { run_ID: started.run.ID, consumer: 'CONVERSATION' });
    const { tokens } = readMessageExamples();
    expect(rows.map((row) => [Number(row.calls), Number(row.inputTokens), Number(row.outputTokens)])).toEqual([
      [1, tokens.inputTokens, tokens.outputTokens],
    ]);
  });

  it('counts nothing without a run for a message that started a run (INT-01 Q6)', async () => {
    expect((await runlessConversationUsage()).calls).toBe(0);
  });
});

describe('sendMessage with no run selected while every agent model call is held back (INT-01 AC-6)', () => {
  /** Step statuses that mean the step has ended. */
  const ENDED = ['DONE', 'NEEDS_DECISION', 'FAILED'];
  let release: () => void = () => undefined;
  let result: SendResult;
  let runId: string;
  let statusesAtReturn: string[];

  beforeAll(async () => {
    await test.data.reset();
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { selectTools, phrase } = ReplayModelAdapter.prototype;
    jest.spyOn(ReplayModelAdapter.prototype, 'selectTools').mockImplementation(async function (this: ReplayModelAdapter, request) {
      await gate;
      return selectTools.call(this, request);
    });
    jest.spyOn(ReplayModelAdapter.prototype, 'phrase').mockImplementation(async function (this: ReplayModelAdapter, request) {
      await gate;
      return phrase.call(this, request);
    });
    try {
      const before = await runIds();
      result = await sendMessage(POST, STORYLINE_GOAL);
      const run = await onlyNewRun(before);
      runId = String(run.ID);
      statusesAtReturn = (await stepsOf(runId)).map((step) => String(step.status));
    } finally {
      release();
    }
    await waitForAgentWork(runId);
    jest.restoreAllMocks();
  });

  afterAll(() => {
    release();
  });

  it('answers with status 200 while the agent model calls are held back (INT-01 AC-6)', () => {
    expect(result.status).toBe(200);
  });

  it('returns before any agent step has ended (INT-01 AC-6)', () => {
    expect([statusesAtReturn.length > 0, statusesAtReturn.filter((status) => ENDED.includes(status))]).toEqual([true, []]);
  });

  it('ends the agent steps once the held model calls are released (INT-01 AC-6)', async () => {
    const statuses = (await stepsOf(runId)).map((step) => String(step.status));
    expect(statuses.some((status) => ENDED.includes(status))).toBe(true);
  });
});

describe('sendMessage with missing values taken from the defaults (INT-01 AC-9 to AC-11, Q1)', () => {
  it('starts 1010, 10/2026 for "Close October and show me what is blocking" and says 1010 was used because the goal named none (INT-01 AC-9)', async () => {
    const started = await startByMessage('Close October and show me what is blocking');
    expect([started.run.companyCode, started.run.fiscalPeriod, replyText(started)]).toEqual([
      '1010',
      '10/2026',
      expect.stringContaining(renderText({ key: 'conversation.assumedCompanyCode', args: ['1010'] })),
    ]);
  });

  it('starts 1010, 10/2026 for "Close company code 1010 and show me what is blocking" and says 10/2026 was used because the goal named none (INT-01 AC-10)', async () => {
    const started = await startByMessage('Close company code 1010 and show me what is blocking');
    expect([started.run.companyCode, started.run.fiscalPeriod, replyText(started)]).toEqual([
      '1010',
      '10/2026',
      expect.stringContaining(renderText({ key: 'conversation.assumedPeriod', args: ['10/2026'] })),
    ]);
  });

  it('starts 1010, 10/2026 for "Start the month-end close" and says both values came from the defaults (INT-01 AC-11)', async () => {
    const started = await startByMessage('Start the month-end close');
    expect([started.run.companyCode, started.run.fiscalPeriod, replyText(started)]).toEqual([
      '1010',
      '10/2026',
      expect.stringContaining(renderText({ key: 'conversation.assumedBoth', args: ['1010', '10/2026'] })),
    ]);
  });

  it('takes the defaults from the settings: with DEFAULT_FISCAL_PERIOD set to 11/2026, "Start the month-end close" starts 11/2026 (INT-01 Q1, D5)', async () => {
    await test.data.reset();
    await setSetting('DEFAULT_FISCAL_PERIOD', '11/2026');
    const before = await runIds();
    await sendMessage(POST, 'Start the month-end close');
    const run = await onlyNewRun(before);
    await waitForAgentWork(String(run.ID));
    expect([run.companyCode, run.fiscalPeriod]).toEqual(['1010', '11/2026']);
  });
});

describe('sendMessage with a goal longer than the goal text (INT-01 AC-39, Q11)', () => {
  const LONG_GOAL = `${STORYLINE_GOAL} ${'and list every open item in detail '.repeat(60)}`.slice(0, 1800);
  let started: Started;

  beforeAll(async () => {
    started = await startByMessage(LONG_GOAL);
  });

  it('accepts a goal of 1,800 characters (INT-01 AC-39)', () => {
    expect([LONG_GOAL.length, started.result.status]).toEqual([1800, 200]);
  });

  it('stores a goal text of exactly 500 characters, equal to the first 500 typed (INT-01 AC-39, Q11)', () => {
    expect(started.run.goalText).toBe(LONG_GOAL.slice(0, 500));
  });

  it('stores the user message with all 1,800 characters as typed (INT-01 AC-39, Q11)', () => {
    expect(started.thread[0]?.text).toBe(LONG_GOAL);
  });
});

describe('sendMessage with typed personal data, scripted (INT-01 AC-38, Q10, R8)', () => {
  let started: Started;
  let requests: ClassificationRequest[];

  beforeAll(async () => {
    const spy = jest.spyOn(ReplayModelAdapter.prototype, 'classify');
    started = await startByMessage(GOAL_WITH_PERSONAL_DATA);
    requests = spy.mock.calls.map(([request]) => request);
  });

  it('starts the run of 1010, 10/2026 (INT-01 AC-38)', () => {
    expect([started.run.companyCode, started.run.fiscalPeriod]).toEqual(['1010', '10/2026']);
  });

  it('classifies once (INT-01 AC-38, AC-6)', () => {
    expect(requests).toHaveLength(1);
  });

  it('sends neither the e-mail address nor the phone number to the model, only their masks (INT-01 AC-38, R8)', () => {
    const text = requests[0]?.text ?? '';
    expect([text.includes(TYPED_EMAIL), text.includes(TYPED_PHONE), text.startsWith('Close October for company code 1010')]).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('stores the user message as typed, with the e-mail address and phone number (INT-01 AC-38, Q10)', () => {
    expect(started.thread[0]?.text).toBe(GOAL_WITH_PERSONAL_DATA);
  });

  it('passes the model no run ID, UUID, e-mail address, time stamp or permission snapshot (INT-01 AC-28, R8)', () => {
    const sent = JSON.stringify(requests[0] ?? {}, (key, value: unknown) => (key === 'signal' ? undefined : value));
    expect([
      UUID_PATTERN.test(sent),
      EMAIL_PATTERN.test(sent),
      TIMESTAMP_PATTERN.test(sent),
      /controller|authSnapshot|companyCodes/.test(sent),
    ]).toEqual([false, false, false, false]);
  });
});

describe('sendMessage scripted with no model service running (INT-01 AC-20, G7, AD-07)', () => {
  let mock: MockModel;
  let restoreHub: () => void;
  let result: SendResult;
  let run: Row;

  beforeAll(async () => {
    await test.data.reset();
    mock = await startMock({ port: 0 });
    restoreHub = configureMock(mock.url);
    const before = await runIds();
    result = await sendMessage(POST, STORYLINE_GOAL);
    run = await onlyNewRun(before);
    await waitForAgentWork(String(run.ID));
  });

  afterAll(async () => {
    restoreHub();
    await mock.close();
  });

  it('starts the run of 1010, 10/2026 (INT-01 AC-20)', () => {
    expect([result.status, run.companyCode, run.fiscalPeriod]).toEqual([200, '1010', '10/2026']);
  });

  it('sends no request to the model service, not even a readiness lookup (INT-01 AC-20, G7)', () => {
    expect([mock.answers.length, mock.lookups.length]).toEqual([0, 0]);
  });
});
