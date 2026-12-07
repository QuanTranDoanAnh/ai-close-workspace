import cds from '@sap/cds';
import { startRun } from '../../srv/orchestrator/run-start';
import { STORYLINE_DOCUMENTS, documentsOfRun, runRow, startInput } from '../helpers/agent-run';
import { NOW, setSetting } from '../helpers/close-run';
import { threadOf } from '../helpers/conversation';
import { unconfigureHub } from '../helpers/hub-stand-in';
import { ROOT } from '../helpers/model';
import { scriptedModel, storylineSelections } from '../helpers/scripted-model';

const test = cds.test(ROOT);

/**
 * INT-01 plan task 8: the F-05 start, extended for a start from the conversation. The run title names the period by
 * month and year (D9); the first two messages of the thread are written with the run (StartInput.messages); a model
 * port resolved by the caller is used as it is, so that the readiness check runs once (StartOptions.model).
 */
const ASSISTANT_REPLY = 'I started the close of period 10/2026 for company code 1010.';

describe('startRun: the run title names the period by month and year (INT-01 D9)', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  it('titles the run of 1010, 10/2026 "Close October 2026 for company code 1010" (INT-01 AC-4, D9)', async () => {
    const { runId, settled } = await startRun(startInput(), { now: () => NOW });
    await settled;
    expect((await runRow(runId)).title).toBe('Close October 2026 for company code 1010');
  });

  it('titles a run of 1010, 09/2026 "Close September 2026 for company code 1010" (INT-01 D9)', async () => {
    await test.data.reset();
    const { runId, settled } = await startRun({ ...startInput(), fiscalPeriod: '09/2026' }, { now: () => NOW });
    await settled;
    expect((await runRow(runId)).title).toBe('Close September 2026 for company code 1010');
  });
});

describe('startRun with the two first messages (INT-01 AC-6)', () => {
  let runId: string;
  let threadAtReturn: Record<string, unknown>[];
  let settled: Promise<void>;

  beforeAll(async () => {
    await test.data.reset();
    const started = await startRun(
      {
        ...startInput(),
        messages: [
          { role: 'USER', text: startInput().goalText, intent: 'START_CLOSE_RUN' },
          { role: 'ASSISTANT', text: ASSISTANT_REPLY },
        ],
      },
      { now: () => NOW },
    );
    runId = started.runId;
    settled = started.settled;
    threadAtReturn = await threadOf(runId);
  });

  afterAll(async () => {
    await settled;
  });

  it('has written both messages when the start returns (INT-01 AC-6)', () => {
    expect(threadAtReturn.map((message) => Number(message.seqNo))).toEqual([1, 2]);
  });

  it('stores seq 1 as role USER with intent START_CLOSE_RUN and the typed text (INT-01 AC-6)', () => {
    expect(threadAtReturn[0]).toMatchObject({ role: 'USER', intent: 'START_CLOSE_RUN', text: startInput().goalText });
  });

  it('stores seq 2 as role ASSISTANT with the reply (INT-01 AC-6)', () => {
    expect(threadAtReturn[1]).toMatchObject({ role: 'ASSISTANT', text: ASSISTANT_REPLY });
  });

  it('adds no message while the agents work (INT-01 AC-6)', async () => {
    await settled;
    expect((await threadOf(runId)).length).toBe(2);
  });
});

describe('startRun without messages, as from the developer REPL (INT-01 plan task 8; F-05 unchanged)', () => {
  it('writes no message (INT-01 AC-6)', async () => {
    await test.data.reset();
    const { runId, settled } = await startRun(startInput(), { now: () => NOW });
    await settled;
    expect(await threadOf(runId)).toEqual([]);
  });
});

describe('startRun with a model port resolved by the caller (INT-01 plan task 8; F-11 Q9)', () => {
  let restoreHub: () => void;
  let runId: string;
  let model: ReturnType<typeof scriptedModel>;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = unconfigureHub();
    model = scriptedModel({ selections: storylineSelections() });
    const started = await startRun(startInput(), { now: () => NOW, model });
    runId = started.runId;
    await started.settled;
  });

  afterAll(async () => {
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('starts although SCRIPTED is false and no hub is configured: the given port is not resolved again (INT-01 AC-5, AC-19)', () => {
    expect(runId).toEqual(expect.any(String));
  });

  it('answers every model call of the agents from the given port (INT-01 AC-5)', () => {
    expect(model.calls.filter((call) => call.kind === 'selectTools').length).toBeGreaterThanOrEqual(6);
  });

  it('reaches the storyline documents 0100000001 to 0100000007 through the given port (INT-01 AC-7, R1)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
  });
});
