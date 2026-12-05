import type { StepStatus } from '../../srv/policy/run-state';
import { deriveRunStatus, stepOutcome } from '../../srv/policy/run-state';

const NOT_STARTED_3: StepStatus[] = ['NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED'];

describe('stepOutcome (architecture 7.5; decision 5)', () => {
  it('ends a step with a failed tool call as FAILED (F-05 AC-26, R7)', () => {
    expect(stepOutcome({ failed: true, heldProposals: 0 })).toBe('FAILED');
  });

  it('ends a finished step with one held proposal as NEEDS_DECISION (F-05 AC-6, R13)', () => {
    expect(stepOutcome({ failed: false, heldProposals: 1 })).toBe('NEEDS_DECISION');
  });

  it('ends a finished step without a held proposal as DONE (F-05 AC-6, R13)', () => {
    expect(stepOutcome({ failed: false, heldProposals: 0 })).toBe('DONE');
  });
});

describe('deriveRunStatus (decision 5)', () => {
  it('waits for a decision while a proposal is pending after steps 1 and 2 (F-05 AC-6, R13)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: ['DONE', 'NEEDS_DECISION', ...NOT_STARTED_3], pendingProposals: 1 })).toBe(
      'WAITING_FOR_DECISION',
    );
  });

  it('waits for a decision while a proposal is pending although step 1 failed (F-05 AC-27)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: ['FAILED', 'NEEDS_DECISION', ...NOT_STARTED_3], pendingProposals: 1 })).toBe(
      'WAITING_FOR_DECISION',
    );
  });

  it('waits for a decision while a proposal is pending and another step is still in progress (F-05 AC-27)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: ['IN_PROGRESS', 'NEEDS_DECISION', ...NOT_STARTED_3], pendingProposals: 1 })).toBe(
      'WAITING_FOR_DECISION',
    );
  });

  it('fails the run once nothing is pending and step 1 had failed (F-05 AC-28)', () => {
    expect(
      deriveRunStatus({ current: 'WAITING_FOR_DECISION', steps: ['FAILED', 'NEEDS_DECISION', ...NOT_STARTED_3], pendingProposals: 0 }),
    ).toBe('FAILED');
  });

  it('fails the run when step 2 failed, step 1 is done and nothing is pending (F-05 AC-26, R7)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: ['DONE', 'FAILED', ...NOT_STARTED_3], pendingProposals: 0 })).toBe('FAILED');
  });

  it('keeps the run RUNNING while an independent step is still in progress next to a failed one (F-05 AC-27)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: ['IN_PROGRESS', 'FAILED', ...NOT_STARTED_3], pendingProposals: 0 })).toBe(
      'RUNNING',
    );
  });

  it('returns to RUNNING after the approval when nothing is pending and no step failed (F-05 AC-7, R13)', () => {
    expect(
      deriveRunStatus({ current: 'WAITING_FOR_DECISION', steps: ['DONE', 'NEEDS_DECISION', ...NOT_STARTED_3], pendingProposals: 0 }),
    ).toBe('RUNNING');
  });

  it('never makes a run with a failed step COMPLETED (F-05 AC-28)', () => {
    const steps: StepStatus[] = ['FAILED', 'DONE', 'DONE', 'DONE', 'DONE'];
    expect(deriveRunStatus({ current: 'RUNNING', steps, pendingProposals: 0 })).not.toBe('COMPLETED');
  });

  it('keeps a COMPLETED run COMPLETED (F-05 AC-7)', () => {
    expect(deriveRunStatus({ current: 'COMPLETED', steps: ['DONE', 'DONE', 'DONE', 'DONE', 'DONE'], pendingProposals: 0 })).toBe(
      'COMPLETED',
    );
  });

  it('gives RUNNING for a run without steps and without pending proposals (F-05 AC-4)', () => {
    expect(deriveRunStatus({ current: 'RUNNING', steps: [], pendingProposals: 0 })).toBe('RUNNING');
  });

  it('gives the same status for the same input on repeated calls (F-05 AC-27)', () => {
    const input = {
      current: 'RUNNING' as const,
      steps: ['FAILED', 'NEEDS_DECISION', ...NOT_STARTED_3] as StepStatus[],
      pendingProposals: 1,
    };
    expect(deriveRunStatus(input)).toBe(deriveRunStatus(input));
  });
});
