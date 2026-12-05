/**
 * Agent contract (AD-04; architecture 5.3): what the agent loop expects of an agent and what it gives each tool.
 * Types only. ToolError is a class and lives in srv/agents/tool-error.tool.ts.
 */
import type { ZodType } from 'zod';
import type { ClosingTaskPort } from './closing-task.port';
import type { LedgerPort } from './ledger.port';
import type { PostingPort } from './posting.port';

/** A text key with its arguments; same shape as the policy TextRef. */
export interface TextRef {
  key: string;
  args: string[];
}

export interface ToolContext {
  /** run.id goes into posting requests, never into a prompt (R8). */
  run: { id: string; companyCode: string; fiscalPeriod: string };
  ledger: LedgerPort;
  closingTasks: ClosingTaskPort;
  posting: PostingPort;
  /** Step-scoped results of earlier tool calls (AC-22). */
  memory: Map<string, unknown>;
  render(text: TextRef): string;
  now(): string;
}

/** The permission a tool needs before it runs, or 'IN_REQUEST' when the posting request checks it (F-04). */
export type ToolPermission = { action: string; companyCodes(input: unknown, context: ToolContext): string[] } | 'IN_REQUEST';

export interface ToolResult<O> {
  /** Validated against the tool's output schema. */
  output: O;
  /** What the model sees: no IDs, keys, time stamps or amounts (R8). */
  modelView: unknown;
  /** Purchase order or similar, for the TOOL_CALL event. */
  sourceReference?: string;
  /** One activity entry (posting, proposal; decision 8). */
  activity?: TextRef;
  /** Counted for the step result (R13); DENIED fails the step. */
  posting?: 'POSTED' | 'HELD';
}

export interface ToolDefinition<I = unknown, O = unknown> {
  name: string;
  description: string;
  input: ZodType<I>;
  output: ZodType<O>;
  permission: ToolPermission;
  /** Throws a ToolError (TextRef) on an unknown reference or a port failure. */
  execute(input: I, context: ToolContext): Promise<ToolResult<O>>;
}

export interface AgentDefinition {
  code: 'CLOSING_ADVISOR' | 'ACCRUALS';
  /** Fixed prompt text; no run data (R8). */
  task: string;
  tools: ToolDefinition[];
  /** Counts from tool results only (R13). */
  stepResult(results: ToolResult<unknown>[]): TextRef;
}
