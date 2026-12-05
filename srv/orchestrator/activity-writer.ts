/** Activity entries of a run (INT-03 data; F-05 decision 8). Runs in the caller's transaction. */
import cds from '@sap/cds';
import { applyKeyFigureEvent } from './run-figures';

/** Inserts one activity entry with a text built in code and raises the run's changeCounter (architecture 9). */
export async function writeActivity(input: {
  runId: string;
  stepId: string;
  agentCode: string;
  text: string;
  status: 'DONE' | 'FAILED';
  occurredAt: string;
}): Promise<void> {
  await cds.run(
    cds.ql.INSERT.into('closeworkspace.AgentActions').entries({
      ID: cds.utils.uuid(),
      run_ID: input.runId,
      step_ID: input.stepId,
      agent_code: input.agentCode,
      text: input.text,
      status: input.status,
      occurredAt: input.occurredAt,
    }),
  );
  await applyKeyFigureEvent(input.runId, 'STATE_CHANGED');
}
