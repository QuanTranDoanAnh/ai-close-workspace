/** The closing advisor (INT-02, scene 1): reads the closing task list and reports the open tasks. */
import type { AgentDefinition, TextRef, ToolResult } from '../../ports/agent.port';
import type { ToolDefinition } from '../../ports/agent.port';
import type { ClosingTaskCounts } from './list-closing-tasks.tool';
import { listClosingTasksTool } from './list-closing-tasks.tool';

function isCounts(output: unknown): output is ClosingTaskCounts {
  return typeof output === 'object' && output !== null && 'open' in output && 'total' in output;
}

/** Open and total tasks from the tool result (R13). */
function stepResult(results: ToolResult<unknown>[]): TextRef {
  const counts = results
    .map((result) => result.output)
    .filter(isCounts)
    .at(-1);
  return { key: 'activity.closingTasksRead', args: [String(counts?.open ?? 0), String(counts?.total ?? 0)] };
}

export const closingAdvisorAgent: AgentDefinition = {
  code: 'CLOSING_ADVISOR',
  task: 'You are the closing advisor of a month-end close. Read the closing task list of the close run once with the tool listClosingTasks, then give the final answer.',
  tools: [listClosingTasksTool as ToolDefinition],
  stepResult,
};
