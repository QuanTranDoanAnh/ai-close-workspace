/**
 * Run and step state (architecture 7.5; F-05 decision 5). Pure: the caller passes the current state in.
 */

/** Values of closeworkspace.PlanStepStatus. */
export type StepStatus =
  'NOT_STARTED' | 'IN_PROGRESS' | 'NEEDS_DECISION' | 'HANDED_OVER' | 'DONE' | 'REJECTED_RETURNED' | 'READY' | 'FAILED';

/** Values of closeworkspace.RunStatus. */
export type RunStatus = 'PLANNING' | 'RUNNING' | 'WAITING_FOR_DECISION' | 'COMPLETED' | 'FAILED';

/** The status a finished agent step ends with: a failed tool call fails it, a held proposal needs a decision (R7, R13). */
export function stepOutcome(input: { failed: boolean; heldProposals: number }): 'DONE' | 'NEEDS_DECISION' | 'FAILED' {
  if (input.failed) {
    return 'FAILED';
  }
  return input.heldProposals > 0 ? 'NEEDS_DECISION' : 'DONE';
}

/**
 * Derives the run status. COMPLETED stays COMPLETED. A pending proposal means WAITING_FOR_DECISION.
 * Otherwise a step in progress keeps the run RUNNING, a failed step fails it, and else it is RUNNING.
 * A run with a failed step never becomes COMPLETED here.
 */
export function deriveRunStatus(input: { current: RunStatus; steps: StepStatus[]; pendingProposals: number }): RunStatus {
  if (input.current === 'COMPLETED') {
    return 'COMPLETED';
  }
  if (input.pendingProposals > 0) {
    return 'WAITING_FOR_DECISION';
  }
  if (input.steps.includes('IN_PROGRESS')) {
    return 'RUNNING';
  }
  if (input.steps.includes('FAILED')) {
    return 'FAILED';
  }
  return 'RUNNING';
}
