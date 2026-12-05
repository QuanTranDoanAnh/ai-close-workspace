/**
 * Permission gate (AD-12; R9): the permission intersection before a tool call or a posting request.
 * A denial writes exactly one PERMISSION_DENIED event under the agent (F-04 AC-15) and nothing else.
 */
import type { AgentAction, AgentGrant } from '../policy/permission-check';
import { checkPermission } from '../policy/permission-check';
import type { Row } from './records';
import { inTransaction } from './records';
import { renderText } from './texts';
import { writeTraceEvent } from './trace-writer';

/** Checks the permission intersection; on a denial traces it and returns the plain-language text, else undefined. */
export async function deniedToolCall(input: {
  run: Row;
  agent: AgentGrant;
  action: AgentAction;
  companyCodes: string[];
  sourceReference?: string;
  now: string;
}): Promise<{ text: string } | undefined> {
  const { run, agent, action, companyCodes, sourceReference, now } = input;
  const result = checkPermission({ agent, action, companyCodes, snapshot: run.authSnapshot as string | null | undefined });
  if (result.allowed) {
    return undefined;
  }
  await inTransaction(() =>
    writeTraceEvent({
      runId: String(run.ID),
      occurredAt: now,
      actor: agent.technicalUser,
      actorType: 'AGENT',
      actionName: 'PERMISSION_DENIED',
      text: { key: 'trace.permissionDenied', args: [action, companyCodes.join(', '), result.side] },
      sourceReference,
    }),
  );
  return { text: renderText(result.text) };
}
