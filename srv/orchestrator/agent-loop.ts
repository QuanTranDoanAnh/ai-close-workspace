/**
 * The bounded agent loop (AD-04, architecture 5.3; F-05 decisions 2, 3, 10): a hand-written tool-calling loop of at
 * most 8 model calls and 30 seconds per step. Each tool call of a batch is validated, permission-checked, executed and
 * traced on its own, in order; the first failure stops the step and the rest of the batch is not executed (R7).
 * Model-call failures end the step without a trace event; the step runner writes the activity entry.
 */
import cds from '@sap/cds';
import { z } from 'zod';
import { ToolError } from '../agents/tool-error.tool';
import type { AgentAction, AgentGrant } from '../policy/permission-check';
import type { AgentDefinition, ToolContext, ToolDefinition, ToolResult } from '../ports/agent.port';
import type { ModelPort, ToolCall, ToolDescription, ToolSelection, TranscriptEntry } from '../ports/model.port';
import { AGENT_LIMITS, callSelectTools, isModelCallFailure } from './model-calls';
import { deniedToolCall } from './permission-gate';
import type { Row } from './records';
import { inTransaction } from './records';
import { writeActivity } from './activity-writer';
import { renderText } from './texts';
import { writeTraceEvent } from './trace-writer';

export { AGENT_LIMITS } from './model-calls';

const LOG = cds.log('orchestrator');
const MS_PER_SECOND = 1000;

export type LoopResult = { ok: true; results: ToolResult<unknown>[]; heldProposals: number } | { ok: false; text: string };

export interface LoopInput {
  agent: AgentDefinition;
  context: ToolContext;
  grant: AgentGrant;
  run: Row;
  step: { id: string; seqNo: number };
  model: ModelPort;
}

type CallOutcome = { ok: true; result: ToolResult<unknown> } | { ok: false; text: string };

function describeTools(tools: ToolDefinition[]): ToolDescription[] {
  return tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.input) }));
}

function toolDescription(toolName: string): string {
  return renderText({ key: `tool.${toolName}`, args: [] });
}

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toolErrorText(error: ToolError): string {
  return typeof error.text === 'string' ? error.text : renderText(error.text);
}

/** One TOOL_CALL event under the agent's technical user (INT-08; decision 10). */
function traceToolCall(input: LoopInput, toolName: string, outcome: 'SUCCEEDED' | 'FAILED', sourceReference?: string): Promise<void> {
  return writeTraceEvent({
    runId: input.context.run.id,
    occurredAt: input.context.now(),
    actor: input.grant.technicalUser,
    actorType: 'AGENT',
    actionName: 'TOOL_CALL',
    text:
      sourceReference === undefined
        ? { key: 'trace.toolCall', args: [toolName] }
        : { key: 'trace.toolCallForSource', args: [toolName, sourceReference] },
    sourceReference,
    outcome,
  });
}

/** A failed tool call: traced as TOOL_CALL FAILED, and the step stops with the text (R7). */
async function failedCall(input: LoopInput, toolName: string, text: string): Promise<CallOutcome> {
  await inTransaction(() => traceToolCall(input, toolName, 'FAILED'));
  return { ok: false, text };
}

/** Executes a tool; read tools run in their own transaction, a posting request opens its own (F-04). */
function execute(tool: ToolDefinition, toolInput: unknown, context: ToolContext): Promise<ToolResult<unknown>> {
  if (tool.permission === 'IN_REQUEST') {
    return tool.execute(toolInput, context);
  }
  return inTransaction(() => tool.execute(toolInput, context));
}

/** The permission intersection before the call; a posting request checks it itself (R9; F-04 AC-15). */
async function denial(input: LoopInput, tool: ToolDefinition, toolInput: unknown): Promise<string | undefined> {
  if (tool.permission === 'IN_REQUEST') {
    return undefined;
  }
  const denied = await deniedToolCall({
    run: input.run,
    agent: input.grant,
    action: tool.permission.action as AgentAction,
    companyCodes: tool.permission.companyCodes(toolInput, input.context),
    now: input.context.now(),
  });
  return denied?.text;
}

async function executed(input: LoopInput, tool: ToolDefinition, toolInput: unknown): Promise<CallOutcome> {
  let result: ToolResult<unknown>;
  try {
    result = await execute(tool, toolInput, input.context);
  } catch (error) {
    if (error instanceof ToolError && error.isDenial) {
      return { ok: false, text: toolErrorText(error) };
    }
    LOG.warn(`tool ${tool.name} failed:`, causeOf(error));
    const text =
      error instanceof ToolError
        ? toolErrorText(error)
        : renderText({ key: 'activity.toolFailed', args: [toolDescription(tool.name), causeOf(error)] });
    return failedCall(input, tool.name, text);
  }
  const output = tool.output.safeParse(result.output);
  if (!output.success) {
    return failedCall(
      input,
      tool.name,
      renderText({ key: 'activity.toolFailed', args: [toolDescription(tool.name), z.prettifyError(output.error)] }),
    );
  }
  return { ok: true, result: { ...result, output: output.data } };
}

/** Validates, checks, executes and traces one tool call of a batch (R4, R7, R9). */
async function runToolCall(input: LoopInput, call: ToolCall): Promise<CallOutcome> {
  const tool = input.agent.tools.find((candidate) => candidate.name === call.tool);
  if (!tool) {
    return failedCall(input, call.tool, renderText({ key: 'activity.toolInputRejected', args: [call.tool] }));
  }
  const parsed = tool.input.safeParse(call.input);
  if (!parsed.success) {
    return failedCall(input, tool.name, renderText({ key: 'activity.toolInputRejected', args: [toolDescription(tool.name)] }));
  }
  const denied = await denial(input, tool, parsed.data);
  if (denied !== undefined) {
    return { ok: false, text: denied };
  }
  const outcome = await executed(input, tool, parsed.data);
  if (!outcome.ok) {
    return outcome;
  }
  const { result } = outcome;
  await inTransaction(async () => {
    await traceToolCall(input, tool.name, 'SUCCEEDED', result.sourceReference);
    if (result.activity) {
      await writeActivity({
        runId: input.context.run.id,
        stepId: input.step.id,
        agentCode: input.agent.code,
        text: renderText(result.activity),
        status: 'DONE',
        occurredAt: input.context.now(),
      });
    }
  });
  return outcome;
}

/** The plain-language text of a failed model call; a cancel caused by the step budget names the budget. */
function modelFailureText(error: unknown, cutByBudget: boolean): string {
  if (isModelCallFailure(error)) {
    if (cutByBudget && error.text.key === 'model.timeout') {
      return renderText({ key: 'model.stepBudget', args: [String(AGENT_LIMITS.stepBudgetMs / MS_PER_SECOND)] });
    }
    return renderText(error.text);
  }
  return renderText({ key: 'model.callFailed', args: [causeOf(error)] });
}

/** The next model answer within the call limit and what is left of the step budget. */
async function nextSelection(
  input: LoopInput,
  request: { callNo: number; tools: ToolDescription[]; transcript: TranscriptEntry[]; startedAt: number },
): Promise<{ ok: true; value: ToolSelection } | { ok: false; text: string }> {
  const remaining = AGENT_LIMITS.stepBudgetMs - (Date.now() - request.startedAt);
  if (remaining <= 0) {
    return { ok: false, text: renderText({ key: 'model.stepBudget', args: [String(AGENT_LIMITS.stepBudgetMs / MS_PER_SECOND)] }) };
  }
  const timeoutMs = Math.min(AGENT_LIMITS.modelCallMs, remaining);
  try {
    const value = await callSelectTools(
      input.model,
      {
        key: { consumer: input.agent.code, stepSeqNo: input.step.seqNo, callNo: request.callNo },
        task: input.agent.task,
        tools: request.tools,
        transcript: structuredClone(request.transcript),
      },
      input.context.run.id,
      timeoutMs,
    );
    return { ok: true, value };
  } catch (error) {
    LOG.warn(`model call ${request.callNo} of ${input.agent.code} failed:`, causeOf(error));
    return { ok: false, text: modelFailureText(error, timeoutMs < AGENT_LIMITS.modelCallMs) };
  }
}

function heldProposals(results: ToolResult<unknown>[]): number {
  return results.filter((result) => result.posting === 'HELD').length;
}

/** Runs the agent of one step until its final answer, a failure, the iteration limit or the step budget. */
export async function runAgentLoop(input: LoopInput): Promise<LoopResult> {
  const startedAt = Date.now();
  const tools = describeTools(input.agent.tools);
  const transcript: TranscriptEntry[] = [];
  const results: ToolResult<unknown>[] = [];
  for (let callNo = 1; callNo <= AGENT_LIMITS.iterations; callNo++) {
    const selection = await nextSelection(input, { callNo, tools, transcript, startedAt });
    if (!selection.ok) {
      return selection;
    }
    if (selection.value.kind === 'FINAL') {
      return { ok: true, results, heldProposals: heldProposals(results) };
    }
    transcript.push({ role: 'TOOL_CALLS', calls: selection.value.calls });
    for (const call of selection.value.calls) {
      const outcome = await runToolCall(input, call);
      if (!outcome.ok) {
        return outcome;
      }
      results.push(outcome.result);
      transcript.push({ role: 'TOOL_RESULT', tool: call.tool, output: outcome.result.modelView });
    }
  }
  return { ok: false, text: renderText({ key: 'model.iterationLimit', args: [String(AGENT_LIMITS.iterations)] }) };
}
