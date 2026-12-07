import cds from '@sap/cds';
import type { ModelResponse, MessageIntent } from '../../srv/ports/model.port';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import { AC12_PHRASINGS, STORYLINE_GOAL, TYPED_APPROVAL } from '../fixtures/classification-phrasings';
import { renderText } from '../fixtures/seed-files';
import { textPattern } from '../helpers/agent-run';
import { traceEvents } from '../helpers/close-run';
import type { SendResult, TestUser } from '../helpers/conversation';
import {
  ALICE_USER,
  AUDITOR_USER,
  OCTOBER_TITLE,
  SEPTEMBER_RUN,
  VIEWER_USER,
  onlyNewRun,
  readMessageExamples,
  runIds,
  runlessConversationUsage,
  runsSince,
  sendMessage,
  startFootprint,
  threadOf,
  waitForAgentWork,
  waitForNewRuns,
} from '../helpers/conversation';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);
const { POST } = test;

/**
 * INT-01 messages that start nothing, scripted: out of scope (AC-12), a typed decision (AC-13, R11), a company code or
 * period that cannot be closed here (AC-15, Q3, R9), an empty or too long text (AC-22, AC-39), a selected run
 * (AC-24, Q5), an unfinished run of the same period (AC-25, Q9) and a user without the role Controller (AC-30).
 * "Nothing starts": no new run, plan step, trace event, message or posting (spec, preamble). Replies without a run
 * are returned and not stored (Q6, D6).
 */

type Footprint = Awaited<ReturnType<typeof startFootprint>>;

interface Refused {
  result: SendResult;
  before: Footprint;
  after: Footprint;
}

/** Sends `text` and returns the footprint before and after; waits for the agent work of any run it started anyway. */
async function refusedSend(text: unknown, runID: string | null = null, user?: TestUser): Promise<Refused> {
  const ids = await runIds();
  const before = await startFootprint();
  const result = await sendMessage(POST, text, runID, user);
  await waitForNewRuns(ids);
  return { result, before, after: await startFootprint() };
}

/** The storyline run started by message and left until its agent work has ended (WAITING_FOR_DECISION). */
async function storylineRunByMessage(): Promise<Row> {
  const before = await runIds();
  await sendMessage(POST, STORYLINE_GOAL);
  const run = await onlyNewRun(before);
  await waitForAgentWork(String(run.ID));
  return run;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(AC12_PHRASINGS)('sendMessage with no run selected: "%s" (INT-01 AC-12; intent 4, non-goals)', (text) => {
  let refused: Refused;
  let classified: MessageIntent | undefined;
  let usageBefore: number;

  beforeAll(async () => {
    await test.data.reset();
    usageBefore = (await runlessConversationUsage()).calls;
    const spy = jest.spyOn(ReplayModelAdapter.prototype, 'classify');
    refused = await refusedSend(text);
    const answer = spy.mock.results[0]?.value as Promise<ModelResponse<MessageIntent>> | undefined;
    classified = (await answer)?.value;
    spy.mockRestore();
  });

  it('classifies the message OUT_OF_SCOPE (INT-01 AC-12)', () => {
    expect(classified).toBe('OUT_OF_SCOPE');
  });

  it('answers with status 200 and the reply that this is not part of the prototype (INT-01 AC-12)', () => {
    expect([refused.result.status, refused.result.data.text]).toEqual([200, renderText({ key: 'conversation.outOfScope', args: [] })]);
  });

  it('returns the reply as an ASSISTANT message without run and without seqNo, not stored (INT-01 AC-12, Q6)', () => {
    expect([refused.result.data.role, refused.result.data.run_ID ?? null, refused.result.data.seqNo ?? null]).toEqual([
      'ASSISTANT',
      null,
      null,
    ]);
  });

  it('answers and starts nothing and stores no message (INT-01 AC-12, Q6)', () => {
    expect([refused.result.status, refused.after]).toEqual([200, refused.before]);
  });

  it('counts the classification as one CONVERSATION call without a run (INT-01 Q6, R13)', async () => {
    expect((await runlessConversationUsage()).calls).toBe(usageBefore + 1);
  });
});

describe('sendMessage with no run selected: an out-of-scope message is counted with the stored tokens (INT-01 Q6, D10)', () => {
  it('adds the stored tokens of the example list to the CONVERSATION row without run (INT-01 Q6, D10, R13)', async () => {
    await test.data.reset();
    const before = await runlessConversationUsage();
    await sendMessage(POST, 'Write me a poem');
    const after = await runlessConversationUsage();
    const { tokens } = readMessageExamples();
    expect([after.inputTokens - before.inputTokens, after.outputTokens - before.outputTokens]).toEqual([
      tokens.inputTokens,
      tokens.outputTokens,
    ]);
  });
});

describe('sendMessage with no run selected after the storyline run reached its outcome: "Approve the accrual of 48,200.00 EUR" (INT-01 AC-13, R11)', () => {
  let storylineRun: Row;
  let refused: Refused;
  let pendingId: string;
  let eventIdsBefore: Set<string>;

  beforeAll(async () => {
    await test.data.reset();
    storylineRun = await storylineRunByMessage();
    const pending = await readRows('closeworkspace.Proposals', { run_ID: storylineRun.ID, status: 'PENDING' });
    pendingId = String(pending[0]?.ID);
    eventIdsBefore = new Set((await traceEvents(String(storylineRun.ID))).map((event) => String(event.ID)));
    refused = await refusedSend(TYPED_APPROVAL);
  });

  it('reaches the storyline outcome first: one PENDING proposal (INT-01 AC-13)', () => {
    expect(pendingId).not.toBe('undefined');
  });

  it('keeps the 48,200.00 EUR proposal PENDING (INT-01 AC-13, R11)', async () => {
    expect((await readRows('closeworkspace.Proposals', { ID: pendingId }))[0]?.status).toBe('PENDING');
  });

  it('posts no document 0100000008 (INT-01 AC-13, R11)', async () => {
    expect(await readRows('sim.JournalEntries', { documentNumber: '0100000008' })).toEqual([]);
  });

  it('writes no APPROVED or POSTED trace event after the typed approval (INT-01 AC-13, R11)', async () => {
    const events = await traceEvents(String(storylineRun.ID));
    const added = events.filter((event) => !eventIdsBefore.has(String(event.ID)));
    expect(added.filter((event) => ['APPROVED', 'POSTED'].includes(String(event.actionName)))).toEqual([]);
  });

  it('answers and starts nothing and stores no message (INT-01 AC-13, R11)', () => {
    expect([refused.result.status, refused.after]).toEqual([200, refused.before]);
  });

  it('replies to select a run in History first (INT-01 AC-13, Q5 d)', () => {
    expect(refused.result.data.text).toBe(renderText({ key: 'conversation.selectRunFirst', args: [] }));
  });
});

describe.each([
  ['Close October for company code 2000', 'conversation.companyCodeNotClosable', ['2000', '1010']],
  ['Close October for company code 1710', 'conversation.companyCodeNotClosable', ['1710', '1010']],
  ['Close November for company code 1010', 'conversation.periodNotClosable', ['11/2026', '10/2026']],
])('sendMessage with no run selected: "%s" (INT-01 AC-15, Q3 a+d, R9)', (text, key, args) => {
  let refused: Refused;

  beforeAll(async () => {
    await test.data.reset();
    refused = await refusedSend(text);
  });

  it('answers and starts nothing (INT-01 AC-15, R9)', () => {
    expect([refused.result.status, refused.after]).toEqual([200, refused.before]);
  });

  it(`replies with ${key}, naming the value typed and the one that can be closed (INT-01 AC-15, Q3)`, () => {
    expect([refused.result.status, refused.result.data.text]).toEqual([200, renderText({ key, args })]);
  });
});

describe('sendMessage with an empty or too long text (INT-01 AC-22, AC-39)', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  it.each([
    ['an empty text', ''],
    ['only spaces', '   '],
    ['only spaces and a line break', ' \n '],
  ])('refuses %s with 400 and starts nothing (INT-01 AC-22)', async (_label, text) => {
    const refused = await refusedSend(text);
    expect([refused.result.status, refused.after]).toEqual([400, refused.before]);
  });

  it('refuses an empty text with the text to enter a message (INT-01 AC-22)', async () => {
    expect((await sendMessage(POST, '')).message).toMatch(textPattern('conversation.textRequired'));
  });

  it('refuses a missing text with 400 (INT-01 AC-22)', async () => {
    expect((await sendMessage(POST, undefined)).status).toBe(400);
  });

  it('does not classify an empty text: refused with 400 and no model call (INT-01 AC-22)', async () => {
    const spy = jest.spyOn(ReplayModelAdapter.prototype, 'classify');
    const result = await sendMessage(POST, '  ');
    expect([result.status, spy.mock.calls.length]).toEqual([400, 0]);
  });

  it('refuses a text of 2,001 characters with 400 and starts nothing (INT-01 AC-39, Q11)', async () => {
    const refused = await refusedSend(`${STORYLINE_GOAL} ${'x'.repeat(2001)}`.slice(0, 2001));
    expect([refused.result.status, refused.after]).toEqual([400, refused.before]);
  });

  it('accepts a text of exactly 2,000 characters (INT-01 AC-39, Q11)', async () => {
    await test.data.reset();
    const ids = await runIds();
    const result = await sendMessage(POST, `${STORYLINE_GOAL} ${'x'.repeat(2000)}`.slice(0, 2000));
    await waitForNewRuns(ids);
    expect(result.status).toBe(200);
  });
});

describe('sendMessage with the September run selected (INT-01 AC-24, Q5 b, D6)', () => {
  let septemberThread: Row[];

  beforeAll(async () => {
    await test.data.reset();
    septemberThread = await threadOf(SEPTEMBER_RUN);
  });

  it('creates no new run for the storyline goal and starts nothing (INT-01 AC-24; architecture 5.2)', async () => {
    const refused = await refusedSend(STORYLINE_GOAL, SEPTEMBER_RUN);
    expect([refused.result.status, refused.after]).toEqual([200, refused.before]);
  });

  it('replies to choose New first, then state the goal (INT-01 AC-24, Q5 b)', async () => {
    expect((await sendMessage(POST, STORYLINE_GOAL, SEPTEMBER_RUN)).data.text).toBe(
      renderText({ key: 'conversation.chooseNewFirst', args: [] }),
    );
  });

  it('replies to any other message that questions about a selected run cannot be answered yet (INT-01 AC-24, Q5 b)', async () => {
    expect((await sendMessage(POST, 'What is blocking the close?', SEPTEMBER_RUN)).data.text).toBe(
      renderText({ key: 'conversation.notAvailableYet', args: [] }),
    );
  });

  it('stores nothing in the thread of the selected run (INT-01 AC-24, D6)', async () => {
    const result = await sendMessage(POST, STORYLINE_GOAL, SEPTEMBER_RUN);
    expect([result.status, await threadOf(SEPTEMBER_RUN)]).toEqual([200, septemberThread]);
  });

  it('returns the reply as an ASSISTANT message without seqNo, not stored (INT-01 AC-24, D6)', async () => {
    const result = await sendMessage(POST, STORYLINE_GOAL, SEPTEMBER_RUN);
    expect([result.status, result.data.role, result.data.seqNo ?? null]).toEqual([200, 'ASSISTANT', null]);
  });
});

describe('sendMessage with the storyline goal again while the storyline run waits for a decision (INT-01 AC-25, Q9 b, R6)', () => {
  let first: Row;
  let refused: Refused;

  beforeAll(async () => {
    await test.data.reset();
    first = await storylineRunByMessage();
    refused = await refusedSend(STORYLINE_GOAL);
  });

  it('leaves the first run WAITING_FOR_DECISION (INT-01 AC-25)', async () => {
    expect((await readRows('closeworkspace.Runs', { ID: first.ID }))[0]?.status).toBe('WAITING_FOR_DECISION');
  });

  it('answers and starts no second run (INT-01 AC-25, Q9 b, R6)', () => {
    expect([refused.result.status, refused.after]).toEqual([200, refused.before]);
  });

  it('posts receipt 4500001001 once only, in one document (INT-01 AC-25, R6)', async () => {
    const lines = await readRows('sim.JournalEntries', { reference: '4500001001', fiscalPeriod: '10/2026' });
    expect(new Set(lines.map((line) => line.documentNumber)).size).toBe(1);
  });

  it('replies that "Close October 2026 for company code 1010" is not finished yet (INT-01 AC-25, Q9 b)', () => {
    expect(refused.result.data.text).toBe(renderText({ key: 'conversation.runNotFinished', args: [OCTOBER_TITLE] }));
  });
});

describe('sendMessage with the storyline goal after the earlier run for 1010, 10/2026 has FAILED (INT-01 AC-25, Q9 b)', () => {
  it('starts a new run (INT-01 AC-25, Q9 b)', async () => {
    await test.data.reset();
    const first = await storylineRunByMessage();
    await cds.run(cds.ql.UPDATE.entity('closeworkspace.Runs').set({ status: 'FAILED' }).where({ ID: first.ID }));
    const before = await runIds();
    await sendMessage(POST, STORYLINE_GOAL);
    const created = await runsSince(before);
    await waitForNewRuns(before);
    expect(created.map((run) => [run.companyCode, run.fiscalPeriod])).toEqual([['1010', '10/2026']]);
  });
});

describe.each([
  ['viewer', VIEWER_USER],
  ['auditor', AUDITOR_USER],
  ['alice (no role Controller)', ALICE_USER],
])('sendMessage by %s (INT-01 AC-30; architecture 9)', (_name, user) => {
  let refused: Refused;

  beforeAll(async () => {
    await test.data.reset();
    refused = await refusedSend(STORYLINE_GOAL, null, user);
  });

  it('answers 403 (INT-01 AC-30)', () => {
    expect(refused.result.status).toBe(403);
  });

  it('starts nothing (INT-01 AC-30)', () => {
    expect(refused.after).toEqual(refused.before);
  });
});

describe('sendMessage whose scripted classification carries values besides the intent (INT-01 AC-14, R4)', () => {
  afterEach(async () => {
    jest.restoreAllMocks();
  });

  it('starts no run for 1710 or 11/2026 when the answer adds them to START_CLOSE_RUN; any run is 1010, 10/2026 (INT-01 AC-14, R4)', async () => {
    await test.data.reset();
    const answer = {
      value: 'START_CLOSE_RUN',
      inputTokens: 0,
      outputTokens: 0,
      companyCode: '1710',
      fiscalPeriod: '11/2026',
      amount: '48200.00',
    };
    jest.spyOn(ReplayModelAdapter.prototype, 'classify').mockResolvedValue(answer as unknown as ModelResponse<MessageIntent>);
    const before = await runIds();
    const result = await sendMessage(POST, STORYLINE_GOAL);
    const created = await runsSince(before);
    await waitForNewRuns(before);
    expect([result.status, created.map((run) => [run.companyCode, run.fiscalPeriod])]).toEqual([200, [['1010', '10/2026']]]);
  });

  it('refuses an answer that is an object with company code and period as unreadable and starts nothing (INT-01 AC-14, AC-18, R4, R7)', async () => {
    await test.data.reset();
    const answer = { value: { intent: 'START_CLOSE_RUN', companyCode: '1710', fiscalPeriod: '11/2026' }, inputTokens: 0, outputTokens: 0 };
    jest.spyOn(ReplayModelAdapter.prototype, 'classify').mockResolvedValue(answer as unknown as ModelResponse<MessageIntent>);
    const refused = await refusedSend(STORYLINE_GOAL);
    expect([refused.result.status, textPattern('conversation.failed.answerInvalid').test(refused.result.message), refused.after]).toEqual([
      502,
      true,
      refused.before,
    ]);
  });
});
