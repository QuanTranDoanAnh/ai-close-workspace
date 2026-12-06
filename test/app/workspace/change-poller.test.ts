import ChangePoller from '../../../app/workspace/webapp/model/ChangePoller';
import type { PollerPorts } from '../../../app/workspace/webapp/model/ChangePoller';

const RUN_A = '000000b0-0000-4000-8000-000000000002';
const RUN_B = '000000b0-0000-4000-8000-000000000001';

/** A port double that records every call; the counter values and failures are set by the test. */
class PortDouble implements PollerPorts {
  counters = new Map<string, number>([
    [RUN_A, 1],
    [RUN_B, 1],
  ]);
  isCounterFailing = false;
  isHistoryFailing = false;
  counterReads: string[] = [];
  runRefreshes = 0;
  historyRefreshes = 0;
  stoppedShown = 0;

  readChangeCounter(runId: string): Promise<number> {
    this.counterReads.push(runId);
    if (this.isCounterFailing) {
      return Promise.reject(new Error('service unreachable'));
    }
    return Promise.resolve(this.counters.get(runId) ?? 0);
  }

  refreshRun(): void {
    this.runRefreshes += 1;
  }

  refreshHistory(): Promise<void> {
    this.historyRefreshes += 1;
    return this.isHistoryFailing ? Promise.reject(new Error('service unreachable')) : Promise.resolve();
  }

  showStopped(): void {
    this.stoppedShown += 1;
  }

  /** Clears the recorded calls, keeping counters and failures. */
  clearCalls(): void {
    this.counterReads = [];
    this.runRefreshes = 0;
    this.historyRefreshes = 0;
  }
}

let ports: PortDouble;
let poller: ChangePoller;

async function advance(ms: number): Promise<void> {
  await jest.advanceTimersByTimeAsync(ms);
}

/** Starts the poller with run A selected and its baseline counter read taken. */
async function startWithRunA(): Promise<void> {
  poller.start();
  poller.selectRun(RUN_A);
  await advance(ChangePoller.COUNTER_INTERVAL_MS);
}

/** The state of AC-25: run A selected, then the counter read fails once and polling stops. */
async function stopByFailedCounterRead(): Promise<void> {
  await startWithRunA();
  ports.isCounterFailing = true;
  await advance(ChangePoller.COUNTER_INTERVAL_MS);
}

beforeEach(() => {
  jest.useFakeTimers();
  ports = new PortDouble();
  poller = new ChangePoller(ports);
});

afterEach(() => {
  poller.destroy();
  jest.useRealTimers();
});

describe('ChangePoller: intervals', () => {
  it('reads the counter every 2,000 ms and refreshes History every 10,000 ms (F-06 AC-21, AC-23)', () => {
    expect([ChangePoller.COUNTER_INTERVAL_MS, ChangePoller.HISTORY_INTERVAL_MS]).toEqual([2000, 10000]);
  });
});

describe('ChangePoller: change counter (AD-06)', () => {
  it('reads the counter of the selected run 9 to 11 times in 20 seconds (F-06 AC-21)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(20000);
    expect(ports.counterReads.length).toBeGreaterThanOrEqual(9);
    expect(ports.counterReads.length).toBeLessThanOrEqual(11);
  });

  it('reads only the selected run (F-06 AC-21)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(20000);
    expect(new Set(ports.counterReads)).toEqual(new Set([RUN_A]));
  });

  it('does not refresh the panes while the counter stays the same for 20 seconds (F-06 AC-21)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(20000);
    expect(ports.runRefreshes).toBe(0);
  });

  it('takes the first read after a selection as baseline without refreshing (F-06 AC-21)', async () => {
    ports.counters.set(RUN_A, 7);
    poller.start();
    poller.selectRun(RUN_A);
    await advance(ChangePoller.COUNTER_INTERVAL_MS);
    expect(ports.counterReads.length).toBeGreaterThanOrEqual(1);
    expect(ports.runRefreshes).toBe(0);
  });

  it('refreshes the run once within 2,000 ms of a counter change (F-06 AC-22)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(5000);
    ports.counters.set(RUN_A, 2);
    await advance(ChangePoller.COUNTER_INTERVAL_MS);
    expect(ports.runRefreshes).toBe(1);
  });

  it('refreshes only once per change while the new value stays (F-06 AC-22)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(5000);
    ports.counters.set(RUN_A, 2);
    await advance(10000);
    expect(ports.runRefreshes).toBe(1);
  });

  it('refreshes again on a second change (F-06 AC-22)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(5000);
    ports.counters.set(RUN_A, 2);
    await advance(5000);
    ports.counters.set(RUN_A, 3);
    await advance(ChangePoller.COUNTER_INTERVAL_MS);
    expect(ports.runRefreshes).toBe(2);
  });
});

describe('ChangePoller: History refresh', () => {
  it('refreshes History at least once within 12 seconds of the start (F-06 AC-23)', async () => {
    poller.start();
    await advance(12000);
    expect(ports.historyRefreshes).toBeGreaterThanOrEqual(1);
  });

  it('refreshes History 3 times in 30 seconds with a run selected (F-06 AC-23)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    await advance(30000);
    expect(ports.historyRefreshes).toBe(3);
  });

  it('never refreshes the run pane because of the History refresh (F-06 AC-23)', async () => {
    poller.start();
    await advance(30000);
    expect(ports.runRefreshes).toBe(0);
  });
});

describe('ChangePoller: run selection', () => {
  it('makes no counter read for the old run after a switch (F-06 AC-24)', async () => {
    await startWithRunA();
    poller.selectRun(RUN_B);
    ports.clearCalls();
    await advance(20000);
    expect(ports.counterReads.filter((runId) => runId === RUN_A)).toEqual([]);
  });

  it('reads the counter of the new run after a switch (F-06 AC-24)', async () => {
    await startWithRunA();
    poller.selectRun(RUN_B);
    ports.clearCalls();
    await advance(20000);
    expect(ports.counterReads.filter((runId) => runId === RUN_B).length).toBeGreaterThanOrEqual(9);
  });

  it('does not refresh the new run because its counter differs from the old run (F-06 AC-24)', async () => {
    ports.counters.set(RUN_B, 42);
    await startWithRunA();
    poller.selectRun(RUN_B);
    await advance(10000);
    expect(ports.runRefreshes).toBe(0);
  });

  it('makes no counter read in 30 seconds after the selection is removed (F-06 AC-24)', async () => {
    await startWithRunA();
    poller.selectRun(undefined);
    ports.clearCalls();
    await advance(30000);
    expect(ports.counterReads).toEqual([]);
  });

  it('keeps refreshing History 3 times in 30 seconds after the selection is removed (F-06 AC-24)', async () => {
    poller.start();
    poller.selectRun(undefined);
    await advance(30000);
    expect(ports.historyRefreshes).toBe(3);
  });

  it('makes no counter read while no run was ever selected (F-06 AC-24)', async () => {
    poller.start();
    await advance(20000);
    expect(ports.counterReads).toEqual([]);
  });

  it('makes no read at all after destroy (F-06 AC-24)', async () => {
    await startWithRunA();
    poller.destroy();
    ports.clearCalls();
    await advance(20000);
    expect([ports.counterReads.length, ports.historyRefreshes]).toEqual([0, 0]);
  });
});

describe('ChangePoller: failed read (decisions 7 and 10)', () => {
  it('shows the stopped message exactly once after a failed counter read (F-06 AC-25, R7)', async () => {
    await stopByFailedCounterRead();
    expect(ports.stoppedShown).toBe(1);
  });

  it('reports that it is stopped after a failed counter read (F-06 AC-25, R7)', async () => {
    await stopByFailedCounterRead();
    expect(poller.isStopped).toBe(true);
  });

  it('sends no counter read and no History refresh in the 20 seconds after a failed read (F-06 AC-25, R7)', async () => {
    await stopByFailedCounterRead();
    ports.clearCalls();
    await advance(20000);
    expect([ports.counterReads.length, ports.historyRefreshes]).toEqual([0, 0]);
  });

  it('does not show the message a second time while stopped (F-06 AC-25, R7)', async () => {
    await stopByFailedCounterRead();
    await advance(20000);
    expect(ports.stoppedShown).toBe(1);
  });

  it('keeps the pane content: no run refresh after a failed read (F-06 AC-25)', async () => {
    await stopByFailedCounterRead();
    await advance(20000);
    expect(ports.runRefreshes).toBe(0);
  });

  it('stops all polling and shows the message once after a failed History refresh (F-06 AC-25, R7)', async () => {
    poller.start();
    poller.selectRun(RUN_A);
    ports.isHistoryFailing = true;
    await advance(ChangePoller.HISTORY_INTERVAL_MS);
    ports.clearCalls();
    await advance(20000);
    expect([ports.stoppedShown, ports.counterReads.length, ports.historyRefreshes, poller.isStopped]).toEqual([1, 0, 0, true]);
  });
});

describe('ChangePoller: Retry after the service is back (decision 7)', () => {
  it('reads the counter at once on retry (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    ports.clearCalls();
    poller.retry();
    await advance(0);
    expect(ports.counterReads).toEqual([RUN_A]);
  });

  it('refreshes the run once on retry when the counter changed during the outage (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    ports.counters.set(RUN_A, 3);
    poller.retry();
    await advance(ChangePoller.COUNTER_INTERVAL_MS * 3);
    expect(ports.runRefreshes).toBe(1);
  });

  it('does not refresh the run on retry when the counter did not change (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    poller.retry();
    await advance(ChangePoller.COUNTER_INTERVAL_MS * 3);
    expect(ports.runRefreshes).toBe(0);
  });

  it('continues the counter reads every 2,000 ms after a successful retry (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    poller.retry();
    await advance(0);
    ports.clearCalls();
    await advance(10000);
    expect(ports.counterReads.length).toBeGreaterThanOrEqual(4);
    expect(ports.counterReads.length).toBeLessThanOrEqual(6);
  });

  it('continues the History refresh every 10,000 ms after a successful retry (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    poller.retry();
    await advance(0);
    ports.clearCalls();
    await advance(20000);
    expect(ports.historyRefreshes).toBe(2);
  });

  it('is no longer stopped after a successful retry (F-06 AC-26)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    poller.retry();
    await advance(0);
    expect(poller.isStopped).toBe(false);
  });

  it('refreshes History at once on retry when no run is selected (F-06 AC-26)', async () => {
    poller.start();
    ports.isHistoryFailing = true;
    await advance(ChangePoller.HISTORY_INTERVAL_MS);
    ports.isHistoryFailing = false;
    ports.clearCalls();
    poller.retry();
    await advance(0);
    expect([ports.historyRefreshes, ports.counterReads.length, poller.isStopped]).toEqual([1, 0, false]);
  });
});

describe('ChangePoller: Retry while the service is still down (decision 7)', () => {
  it('makes exactly one read on retry and no further read afterwards (F-06 AC-27, R7)', async () => {
    await stopByFailedCounterRead();
    ports.clearCalls();
    poller.retry();
    await advance(20000);
    expect(ports.counterReads).toEqual([RUN_A]);
  });

  it('shows the stopped message once more, two in total (F-06 AC-27, R7)', async () => {
    await stopByFailedCounterRead();
    poller.retry();
    await advance(20000);
    expect(ports.stoppedShown).toBe(2);
  });

  it('stays stopped and sends no History refresh (F-06 AC-27, R7)', async () => {
    await stopByFailedCounterRead();
    ports.clearCalls();
    poller.retry();
    await advance(20000);
    expect([poller.isStopped, ports.historyRefreshes]).toEqual([true, 0]);
  });

  it('keeps the pane content: no run refresh after a failed retry (F-06 AC-27)', async () => {
    await stopByFailedCounterRead();
    poller.retry();
    await advance(20000);
    expect(ports.runRefreshes).toBe(0);
  });
});

describe('ChangePoller: message closed without Retry (decision 9)', () => {
  it('stays stopped with no read for 20 seconds (F-06 AC-25, decision 9)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    ports.clearCalls();
    await advance(20000);
    expect([poller.isStopped, ports.counterReads.length, ports.historyRefreshes]).toEqual([true, 0, 0]);
  });

  it('resumes the counter reads when a run is selected afterwards (F-06 AC-24, decision 9)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    ports.clearCalls();
    poller.selectRun(RUN_A);
    await advance(20000);
    expect(ports.counterReads.length).toBeGreaterThanOrEqual(9);
  });

  it('resumes the History refresh when a run is selected afterwards (F-06 AC-24, decision 9)', async () => {
    await stopByFailedCounterRead();
    ports.isCounterFailing = false;
    ports.clearCalls();
    poller.selectRun(RUN_A);
    await advance(30000);
    expect([poller.isStopped, ports.historyRefreshes >= 2]).toEqual([false, true]);
  });
});
