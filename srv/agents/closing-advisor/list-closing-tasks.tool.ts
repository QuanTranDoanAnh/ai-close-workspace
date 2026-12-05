/** Tool listClosingTasks: reads the closing task list of the run's company code and period (INT-02, scene 1). */
import { z } from 'zod';
import type { ToolContext, ToolDefinition, ToolResult } from '../../ports/agent.port';

const input = z.strictObject({});

const output = z.strictObject({
  total: z.number().int().nonnegative(),
  open: z.number().int().nonnegative(),
});

export type ClosingTaskCounts = z.infer<typeof output>;

async function execute(_input: z.infer<typeof input>, context: ToolContext): Promise<ToolResult<ClosingTaskCounts>> {
  const tasks = await context.closingTasks.listClosingTasks(context.run.companyCode, context.run.fiscalPeriod);
  return {
    output: { total: tasks.length, open: tasks.filter((task) => task.isOpen).length },
    // The model sees order, title, owner and state only: no IDs, no company code, no period (R8).
    modelView: tasks.map((task) => ({ seqNo: task.seqNo, title: task.title, owner: task.owner, isOpen: task.isOpen })),
  };
}

export const listClosingTasksTool: ToolDefinition<z.infer<typeof input>, ClosingTaskCounts> = {
  name: 'listClosingTasks',
  description: 'Reads the closing task list of the close run, with title, owner and whether each task is still open.',
  input,
  output,
  permission: { action: 'READ_CLOSING_TASKS', companyCodes: (_input, context) => [context.run.companyCode] },
  execute,
};
