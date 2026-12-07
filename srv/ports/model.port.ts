/**
 * Model port (architecture 5.4; AD-07; F-05 decision 3): the only boundary between the agents and a language model.
 * Types only. The replay adapter answers from stored responses; the orchestration adapter reaches a live model (F-10).
 */

/** Values of closeworkspace.ModelUsageConsumer. */
export type ModelConsumer = 'CLOSING_ADVISOR' | 'ACCRUALS' | 'INTERCOMPANY' | 'CASH_MATCHING' | 'RECEIVABLES' | 'CONVERSATION';

/** Replay key (decision 4): agent, step and call number. A live adapter ignores it. */
export interface ModelCallKey {
  consumer: ModelConsumer;
  stepSeqNo: number;
  callNo: number;
}

/** A tool as the model sees it; the input schema is a JSON schema. */
export interface ToolDescription {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** One tool call chosen by the model: a tool name and an input that is validated before it runs. */
export interface ToolCall {
  tool: string;
  input: unknown;
}

/** The conversation so far, as the model sees it. Tool results carry the model view only (R8). */
export type TranscriptEntry = { role: 'TOOL_CALLS'; calls: ToolCall[] } | { role: 'TOOL_RESULT'; tool: string; output: unknown };

export interface ToolSelectionRequest {
  key: ModelCallKey;
  task: string;
  tools: ToolDescription[];
  transcript: TranscriptEntry[];
  signal: AbortSignal;
}

/** One iteration may return several calls (decision 2). FINAL carries no figures: results come from tool results (R13). */
export type ToolSelection = { kind: 'TOOL_CALLS'; calls: ToolCall[] } | { kind: 'FINAL' };

/** Placeholders are names only, never values (R4). */
export interface PhrasingRequest {
  key: ModelCallKey;
  instruction: string;
  placeholders: string[];
  signal: AbortSignal;
}

/** Values of closeworkspace.MessageIntent. */
export type MessageIntent =
  | 'START_CLOSE_RUN'
  | 'ASK_BLOCKERS'
  | 'EXPLAIN_PROPOSAL'
  | 'SHOW_EVIDENCE'
  | 'REQUEST_DECISION'
  | 'SUMMARISE'
  | 'SCHEDULE_CHECK'
  | 'OUT_OF_SCOPE';

/** The masked typed text and the intent list only (R8, INT-01 AC-28). Key is CONVERSATION/1/1; a live adapter ignores it. */
export interface ClassificationRequest {
  key: ModelCallKey;
  text: string;
  intents: MessageIntent[];
  signal: AbortSignal;
}

export interface ModelResponse<T> {
  value: T;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Shape of a failed model call (replay miss, timeout, number check). Adapters and the orchestrator reject with an
 * object of this shape; the text is rendered through the service texts. Ports hold no classes (SRV-10).
 */
export interface ModelCallFailure {
  text: { key: string; args: string[] };
}

export interface ModelPort {
  selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>>;
  /** Text with {name} placeholders. */
  phrase(request: PhrasingRequest): Promise<ModelResponse<string>>;
  /** One intent of the list, nothing else (INT-01 Q2, R4). */
  classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>>;
}
