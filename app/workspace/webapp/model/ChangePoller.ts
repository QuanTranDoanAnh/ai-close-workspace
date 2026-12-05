/**
 * Polls the change counter of the selected run and refreshes the History list (AD-06, F-06 decisions 7, 9, 10).
 * The first failed read of either kind stops all polling and reports it once; Retry makes one read and resumes on
 * success. The module has no import and uses the global timers, so Jest fake timers drive it.
 */

/** What the poller needs from the app; the controller implements it. */
export interface PollerPorts {
  /** Reads the change counter of a run in its own request, without refreshing a pane. */
  readChangeCounter(runId: string): Promise<number>;
  /** Refreshes the one run context (Workspace and Conversation). */
  refreshRun(): void;
  /** Refreshes the History list binding. */
  refreshHistory(): Promise<void>;
  /** Opens the one "polling stopped" message box. */
  showStopped(): void;
}

type TimerHandle = ReturnType<typeof setInterval>;

export default class ChangePoller {
  static readonly COUNTER_INTERVAL_MS = 2000;
  static readonly HISTORY_INTERVAL_MS = 10000;

  private readonly ports: PollerPorts;
  private runId: string | undefined;
  private baseline: number | undefined;
  private isStarted = false;
  private stopped = false;
  /** Increased on every selection, stop and destroy; a read that returns with an older value is ignored. */
  private generation = 0;
  private counterTimer: TimerHandle | undefined;
  private historyTimer: TimerHandle | undefined;

  constructor(ports: PollerPorts) {
    this.ports = ports;
  }

  /** True after a failed read until a successful Retry or a new selection. */
  get isStopped(): boolean {
    return this.stopped;
  }

  /** Starts the History refresh and, if a run is selected, the counter reads. */
  start(): void {
    this.isStarted = true;
    this.stopped = false;
    this.startTimers();
  }

  /** Switches to another run, or to none. After a stop, a selection resumes polling (decision 9). */
  selectRun(runId?: string): void {
    this.runId = runId;
    this.baseline = undefined;
    this.generation += 1;
    if (!this.isStarted) {
      return;
    }
    if (this.stopped) {
      this.stopped = false;
      this.startTimers();
      return;
    }
    this.startCounterTimer();
  }

  /** One immediate read after a stop; success resumes both intervals, failure reports the stop once more. */
  retry(): void {
    if (!this.stopped) {
      return;
    }
    const generation = this.generation;
    const runId = this.runId;
    const resume = (): void => {
      if (generation !== this.generation || !this.stopped) {
        return;
      }
      this.stopped = false;
      this.startTimers();
    };
    const fail = (): void => {
      if (generation === this.generation && this.stopped) {
        this.ports.showStopped();
      }
    };
    if (runId === undefined) {
      this.ports.refreshHistory().then(resume, fail);
      return;
    }
    this.ports.readChangeCounter(runId).then((value) => {
      if (generation !== this.generation || !this.stopped) {
        return;
      }
      this.takeCounter(value);
      resume();
    }, fail);
  }

  /** Stops all timers and ignores reads still under way. */
  destroy(): void {
    this.isStarted = false;
    this.generation += 1;
    this.clearTimers();
  }

  private startTimers(): void {
    this.clearTimers();
    this.historyTimer = setInterval(() => this.readHistory(), ChangePoller.HISTORY_INTERVAL_MS);
    this.startCounterTimer();
  }

  private startCounterTimer(): void {
    if (this.counterTimer !== undefined) {
      clearInterval(this.counterTimer);
      this.counterTimer = undefined;
    }
    if (this.runId !== undefined) {
      this.counterTimer = setInterval(() => this.readCounter(), ChangePoller.COUNTER_INTERVAL_MS);
    }
  }

  private clearTimers(): void {
    if (this.counterTimer !== undefined) {
      clearInterval(this.counterTimer);
      this.counterTimer = undefined;
    }
    if (this.historyTimer !== undefined) {
      clearInterval(this.historyTimer);
      this.historyTimer = undefined;
    }
  }

  private readCounter(): void {
    const runId = this.runId;
    if (runId === undefined || this.stopped) {
      return;
    }
    const generation = this.generation;
    this.ports.readChangeCounter(runId).then(
      (value) => {
        if (generation === this.generation && !this.stopped) {
          this.takeCounter(value);
        }
      },
      () => this.stop(generation),
    );
  }

  private readHistory(): void {
    if (this.stopped) {
      return;
    }
    const generation = this.generation;
    this.ports.refreshHistory().then(
      () => undefined,
      () => this.stop(generation),
    );
  }

  /** Takes the first value as baseline; a later, different value refreshes the run once. */
  private takeCounter(value: number): void {
    if (this.baseline === undefined) {
      this.baseline = value;
      return;
    }
    if (value !== this.baseline) {
      this.baseline = value;
      this.ports.refreshRun();
    }
  }

  /** Stops both intervals and reports it exactly once (decision 10). */
  private stop(generation: number): void {
    if (generation !== this.generation || this.stopped || !this.isStarted) {
      return;
    }
    this.stopped = true;
    this.clearTimers();
    this.ports.showStopped();
  }
}
