/** The key figures of a run, as stored on Runs (R13). */
export interface KeyFigures {
  postingsAuto: number;
  postingsApproved: number;
  blockersNow: number;
  changeCounter: number;
}

/** What happened in the run. A clearing counts as AUTO_POSTED. */
export type KeyFigureEvent = 'AUTO_POSTED' | 'APPROVED_POSTED' | 'REVERSED' | 'STATE_CHANGED';

const POSTING_CHANGES: Record<KeyFigureEvent, { postingsAuto: number; postingsApproved: number }> = {
  AUTO_POSTED: { postingsAuto: 1, postingsApproved: 0 },
  APPROVED_POSTED: { postingsAuto: 0, postingsApproved: 1 },
  REVERSED: { postingsAuto: 0, postingsApproved: -1 },
  STATE_CHANGED: { postingsAuto: 0, postingsApproved: 0 },
};

/** Blockers are pending proposals, open handoffs and open closing tasks (R13). */
export function countBlockers(input: { pendingProposals: number; openHandoffs: number; openClosingTasks: number }): number {
  return input.pendingProposals + input.openHandoffs + input.openClosingTasks;
}

/** The figures after one event; changeCounter rises by one on every event (R13, intent 13 check value). */
export function nextKeyFigures(current: KeyFigures, event: KeyFigureEvent, blockersNow: number): KeyFigures {
  const change = POSTING_CHANGES[event];
  return {
    postingsAuto: current.postingsAuto + change.postingsAuto,
    postingsApproved: current.postingsApproved + change.postingsApproved,
    blockersNow,
    changeCounter: current.changeCounter + 1,
  };
}
