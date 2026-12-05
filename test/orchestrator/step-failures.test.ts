import cds from '@sap/cds';
import { SimClosingTaskAdapter } from '../../srv/adapters/sim/closing-task.adapter';
import { SimLedgerAdapter } from '../../srv/adapters/sim/ledger.adapter';
import { approveProposal } from '../../srv/orchestrator/proposal-lifecycle';
import type { ClosingTaskPort } from '../../srv/ports/closing-task.port';
import type { LedgerPort } from '../../srv/ports/ledger.port';
import {
  ACCRUALS_USER,
  CLOSE_USER,
  actionEvents,
  documentsOfRun,
  eventsBy,
  failedActivities,
  hasTextOf,
  journalOfRun,
  pendingProposals,
  runRow,
  startTestRun,
  stepStatuses,
  toolCallEvents,
  usageCalls,
} from '../helpers/agent-run';
import { CONTROLLER, NOW, proposalsOf, runFigures } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';

const test = cds.test(ROOT);

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a run whose ledger read of the receipts fails (R7)', () => {
  let runId: string;
  let events: Row[];

  beforeAll(async () => {
    await test.data.reset();
    const spy = jest
      .spyOn(SimLedgerAdapter.prototype, 'listUninvoicedReceipts')
      .mockRejectedValue(new Error('LedgerPort: reading the uninvoiced receipts failed'));
    ({ runId } = await startTestRun());
    events = await eventsBy(runId, ACCRUALS_USER);
    spy.mockRestore();
  });

  it('ends step 2 FAILED (F-05 AC-26, R7)', async () => {
    expect((await stepStatuses(runId))[1]).toBe('FAILED');
  });

  it('writes a FAILED activity entry that the receipts without invoice could not be read (F-05 AC-26, R7)', async () => {
    const failed = (await failedActivities(runId)).filter((row) => row.agent_code === 'ACCRUALS');
    expect(failed).toHaveLength(1);
    expect(hasTextOf(failed, 'tool.listUninvoicedReceipts')).toBe(true);
  });

  it('writes exactly one event by AGENT_ACCR_01: a TOOL_CALL event FAILED naming the receipts tool (F-05 AC-26, R7)', () => {
    expect(events).toHaveLength(1);
    expect(toolCallEvents(events, 'FAILED', 'listUninvoicedReceipts')).toHaveLength(1);
  });

  it('creates no journal line and no proposal (F-05 AC-26, R7)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
    expect(await proposalsOf(runId)).toEqual([]);
  });

  it('makes no further model call for step 2: ACCRUALS usage counts 1 call (F-05 AC-26, R7)', async () => {
    expect(await usageCalls(runId, 'ACCRUALS')).toBe(1);
  });

  it('still ends step 1 DONE (F-05 AC-26, R7)', async () => {
    expect((await stepStatuses(runId))[0]).toBe('DONE');
  });

  it('fails the run: nothing pending, one step failed (F-05 AC-26, R7)', async () => {
    expect((await runRow(runId)).status).toBe('FAILED');
  });
});

describe('a run whose closing task read of the closing advisor fails (decision 5)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    const failing: ClosingTaskPort = {
      listClosingTasks: () => Promise.reject(new Error('ClosingTaskPort: the closing tasks could not be read')),
    };
    ({ runId } = await startTestRun({ start: { ports: { closingTasks: failing } } }));
  });

  it('ends step 1 FAILED (F-05 AC-27)', async () => {
    expect((await stepStatuses(runId))[0]).toBe('FAILED');
  });

  it('writes one TOOL_CALL event FAILED by AGENT_CLOSE_01 and no other event by it (F-05 AC-27)', async () => {
    const events = await eventsBy(runId, CLOSE_USER);
    expect(events).toHaveLength(1);
    expect(toolCallEvents(events, 'FAILED', 'listClosingTasks')).toHaveLength(1);
  });

  it('lets step 2 finish NEEDS_DECISION with the 48,200.00 EUR proposal pending (F-05 AC-27)', async () => {
    expect((await stepStatuses(runId))[1]).toBe('NEEDS_DECISION');
    expect((await pendingProposals(runId)).map((row) => cents(row.amount))).toEqual([4820000]);
  });

  it('posts the 7 accruals of step 2 (F-05 AC-27)', async () => {
    expect(await documentsOfRun(runId)).toHaveLength(7);
  });

  it('keeps the run WAITING_FOR_DECISION, not FAILED (F-05 AC-27)', async () => {
    expect((await runRow(runId)).status).toBe('WAITING_FOR_DECISION');
  });

  describe('then the controller approves the pending proposal', () => {
    let documentNumber: unknown;

    beforeAll(async () => {
      const id = (await pendingProposals(runId))[0]?.ID;
      documentNumber = (await approveProposal(String(id), CONTROLLER, NOW)).documentNumber;
    });

    it('approves it as document 0100000008 (F-05 AC-28)', () => {
      expect(documentNumber).toBe('0100000008');
    });

    it('counts postingsApproved 1 (F-05 AC-28)', async () => {
      expect((await runFigures(runId)).postingsApproved).toBe(1);
    });

    it('then fails the run: nothing pending, step 1 failed (F-05 AC-28)', async () => {
      expect((await runRow(runId)).status).toBe('FAILED');
    });
  });
});

describe('a run with an empty permission snapshot (R9)', () => {
  let runId: string;
  let agentPortCalls: number;

  beforeAll(async () => {
    await test.data.reset();
    let calls = 0;
    const ledger = new SimLedgerAdapter();
    const closing = new SimClosingTaskAdapter();
    const countingLedger: LedgerPort = {
      listUninvoicedReceipts: (...args) => {
        calls += 1;
        return ledger.listUninvoicedReceipts(...args);
      },
      listAccrualHistory: (...args) => {
        calls += 1;
        return ledger.listAccrualHistory(...args);
      },
      listIntercompanyItems: (...args) => {
        calls += 1;
        return ledger.listIntercompanyItems(...args);
      },
      listOpenItems: (...args) => {
        calls += 1;
        return ledger.listOpenItems(...args);
      },
      postJournalEntry: (...args) => {
        calls += 1;
        return ledger.postJournalEntry(...args);
      },
      clearOpenItem: (...args) => {
        calls += 1;
        return ledger.clearOpenItem(...args);
      },
    };
    const countingClosing: ClosingTaskPort = {
      listClosingTasks: (...args) => {
        calls += 1;
        return closing.listClosingTasks(...args);
      },
    };
    ({ runId } = await startTestRun({ companyCodes: [], start: { ports: { ledger: countingLedger, closingTasks: countingClosing } } }));
    agentPortCalls = calls;
  });

  it('ends steps 1 and 2 FAILED (F-05 AC-30, R9)', async () => {
    expect((await stepStatuses(runId)).slice(0, 2)).toEqual(['FAILED', 'FAILED']);
  });

  it('makes no port read or write for the agents (F-05 AC-30, R9)', () => {
    expect(agentPortCalls).toBe(0);
  });

  it('writes one PERMISSION_DENIED event per agent (F-05 AC-30, R9)', async () => {
    expect(actionEvents(await eventsBy(runId, CLOSE_USER), 'PERMISSION_DENIED')).toHaveLength(1);
    expect(actionEvents(await eventsBy(runId, ACCRUALS_USER), 'PERMISSION_DENIED')).toHaveLength(1);
  });

  it('writes no TOOL_CALL event (F-05 AC-30, R9)', async () => {
    expect(toolCallEvents([...(await eventsBy(runId, CLOSE_USER)), ...(await eventsBy(runId, ACCRUALS_USER))])).toEqual([]);
  });

  it('posts nothing (F-05 AC-30, R9)', async () => {
    expect(await journalOfRun(runId)).toEqual([]);
  });

  it('fails the run (F-05 AC-30, R9)', async () => {
    expect((await runRow(runId)).status).toBe('FAILED');
  });
});
