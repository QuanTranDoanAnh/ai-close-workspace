/**
 * Trace writer (INT-08; architecture 10, trace integrity): the only code that writes trace events.
 * It inserts and never updates or deletes. Runs in the caller's transaction.
 */
import cds from '@sap/cds';
import type { TextRef } from '../policy/permission-check';
import { renderText } from './texts';

const ENTITY = 'closeworkspace.TraceEvents';

/** Values of closeworkspace.TraceAction. */
export type TraceAction =
  | 'START_RUN'
  | 'COMPLETE_STEP'
  | 'POSTED'
  | 'CLEARED'
  | 'APPROVAL_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVERSED'
  | 'REOPENED'
  | 'PERMISSION_DENIED'
  | 'TOOL_CALL';

/** Values of closeworkspace.TraceOutcome; set on TOOL_CALL events only (F-05 decision 10). */
export type TraceOutcome = 'SUCCEEDED' | 'FAILED';

export interface TraceInput {
  runId: string;
  occurredAt: string;
  actor: string;
  actorType: 'AGENT' | 'HUMAN';
  actionName: TraceAction;
  text: TextRef;
  reference?: string;
  sourceReference?: string;
  outcome?: TraceOutcome;
}

/** Inserts one trace event; the text is stored rendered (INT-08). */
export async function writeTraceEvent(event: TraceInput): Promise<void> {
  await cds.run(
    cds.ql.INSERT.into(ENTITY).entries({
      ID: cds.utils.uuid(),
      run_ID: event.runId,
      occurredAt: event.occurredAt,
      actor: event.actor,
      actorType: event.actorType,
      actionName: event.actionName,
      text: renderText(event.text),
      reference: event.reference ?? null,
      sourceReference: event.sourceReference ?? null,
      outcome: event.outcome ?? null,
    }),
  );
}

/** The document number of an earlier automatic posting or clearing of the same source, if any (R6). */
export async function findAgentEvent(input: {
  runId: string;
  actor: string;
  actionName: 'POSTED' | 'CLEARED';
  sourceReference: string;
}): Promise<string | undefined> {
  const rows: unknown = await cds.run(
    cds.ql.SELECT.from(ENTITY)
      .columns('reference')
      .where({ run_ID: input.runId, actor: input.actor, actionName: input.actionName, sourceReference: input.sourceReference })
      .limit(1),
  );
  const reference = Array.isArray(rows) ? (rows[0] as { reference?: unknown } | undefined)?.reference : undefined;
  return typeof reference === 'string' && reference !== '' ? reference : undefined;
}
