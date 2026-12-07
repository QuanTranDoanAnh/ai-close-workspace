/**
 * Live model adapter (architecture 5.4, 10; AD-15; F-10): reaches a model through the orchestration service of the
 * generative AI hub with the orchestration client of the SAP Cloud SDK for AI. Temperature 0, input and output
 * filtering on with the service's default thresholds (Q9), no retry (Q5). The replay key is ignored.
 *
 * Without a destination the SDK reads the `aicore` service binding itself; this adapter never reads credentials
 * (F-10 decision 3). Prompts and replies are never logged (SRV-15).
 */
import cds from '@sap/cds';
import { OrchestrationClient, buildAzureContentSafetyFilter } from '@sap-ai-sdk/orchestration';
import type { ChatCompletionTool, ChatMessage, OrchestrationModuleConfig } from '@sap-ai-sdk/orchestration';
import { z } from 'zod';
import type {
  ClassificationRequest,
  MessageIntent,
  ModelCallFailure,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolCall,
  ToolDescription,
  ToolSelection,
  ToolSelectionRequest,
  TranscriptEntry,
} from '../../ports/model.port';

const LOG = cds.log('model');

/** Deployment, resource group and model of the orchestration service (Q2). */
export interface OrchestrationConfig {
  deploymentId: string;
  resourceGroup: string;
  modelName: string;
}

/** Fixed instructions of the adapter; the agent task itself comes from the agent (F-05 decision 3). */
const SELECTION_INSTRUCTION =
  'Continue the task. Call the tools you need; make all independent tool calls of one stage together in one reply. ' +
  'Refer to records only by the references that earlier tool results gave you. Reply without tool calls when the task is done.';
const PHRASING_INSTRUCTION =
  'Write the requested text in one or two plain sentences. Write every value only as its placeholder in curly braces, ' +
  'for example {name}. Never write a number, amount, account, document number or date yourself.';
const CLASSIFICATION_INSTRUCTION =
  'Classify the message of the user into exactly one of the listed intents by calling classifyMessage once. ' +
  'Choose OUT_OF_SCOPE for anything that is not about the month-end close. Do not answer the message itself.';
const CLASSIFICATION_TOOL = 'classifyMessage';

const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_MANY_REQUESTS = 429;

/** The parts of the completion answer the adapter uses, validated before use (service-layer rules). */
const answerSchema = z.object({
  final_result: z.object({
    choices: z
      .array(
        z.object({
          index: z.number(),
          finish_reason: z.string().optional(),
          message: z.object({
            content: z.unknown().optional(),
            tool_calls: z.array(z.object({ function: z.object({ name: z.string().min(1), arguments: z.string() }) })).optional(),
          }),
        }),
      )
      .min(1),
    usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative() }),
  }),
});

type Answer = z.infer<typeof answerSchema>;
type Choice = Answer['final_result']['choices'][number];

/** A failed live call; carries the ModelCallFailure shape of the model port (R7). */
class LiveCallError extends Error implements ModelCallFailure {
  readonly text: { key: string; args: string[] };

  constructor(key: string, args: string[] = []) {
    super(`${key} ${args.join(' ')}`.trim());
    this.name = 'LiveCallError';
    this.text = { key, args };
  }
}

function filtering(): OrchestrationModuleConfig['filtering'] {
  return {
    input: { filters: [buildAzureContentSafetyFilter('input')] },
    output: { filters: [buildAzureContentSafetyFilter('output')] },
  };
}

/** A tool as a strict function tool; the JSON schema without its `$schema` key (R4). */
function functionTool(tool: ToolDescription): ChatCompletionTool {
  const { $schema: _schema, ...parameters } = tool.inputSchema;
  return { type: 'function', function: { name: tool.name, description: tool.description, parameters, strict: true } };
}

/** The classification tool: one strict parameter `intent`, an enum of the listed intents (INT-01 Q2). */
function classificationTool(intents: MessageIntent[]): ChatCompletionTool {
  return {
    type: 'function',
    function: {
      name: CLASSIFICATION_TOOL,
      description: 'Records the intent of the message.',
      parameters: {
        type: 'object',
        properties: { intent: { type: 'string', enum: [...intents] } },
        required: ['intent'],
        additionalProperties: false,
      },
      strict: true,
    },
  };
}

/** The transcript as assistant tool calls and tool messages; tool call IDs are deterministic (`call_<entry>_<n>`). */
function transcriptMessages(transcript: TranscriptEntry[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const open: string[] = [];
  transcript.forEach((entry, index) => {
    if (entry.role === 'TOOL_CALLS') {
      const toolCalls = entry.calls.map((call, n) => ({
        id: `call_${index + 1}_${n + 1}`,
        type: 'function' as const,
        function: { name: call.tool, arguments: JSON.stringify(call.input ?? {}) },
      }));
      open.push(...toolCalls.map((call) => call.id));
      messages.push({ role: 'assistant', content: '', tool_calls: toolCalls });
      return;
    }
    messages.push({ role: 'tool', tool_call_id: open.shift() ?? `call_${index + 1}_1`, content: JSON.stringify(entry.output ?? null) });
  });
  return messages;
}

/** The HTTP response of a failed request, searched along the cause chain of the SDK error. */
function httpResponseOf(error: unknown): { status: number; data: unknown } | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const response = (current as { response?: { status?: unknown; data?: unknown } }).response;
    if (typeof response?.status === 'number') {
      return { status: response.status, data: response.data };
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function isAxiosError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    if ((current as { isAxiosError?: unknown }).isAxiosError === true) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Whether an error body names the input filter of the filtering module. */
function isInputFiltered(status: number, data: unknown): boolean {
  const location = (data as { error?: { location?: unknown } } | undefined)?.error?.location;
  return status === HTTP_BAD_REQUEST && typeof location === 'string' && /input filter/i.test(location);
}

/** The failure of an HTTP answer: its own text for a rate limit and the input filter, otherwise the status (F-11 Q5). */
function httpFailureOf(status: number, data: unknown): LiveCallError {
  if (status === HTTP_TOO_MANY_REQUESTS) {
    return new LiveCallError('model.tooManyRequests');
  }
  return isInputFiltered(status, data)
    ? new LiveCallError('model.requestBlocked')
    : new LiveCallError('model.callFailed', [String(status)]);
}

/** A failed request as the failure of the model port (R7; F-10 plan, adapter answer and failures; F-11 Q5). */
function failureOf(error: unknown, signal: AbortSignal): LiveCallError {
  if (signal.aborted) {
    return new LiveCallError('model.callFailed', ['aborted']);
  }
  const response = httpResponseOf(error);
  if (response !== undefined) {
    LOG.warn(`model call failed with HTTP status ${response.status}`);
    return httpFailureOf(response.status, response.data);
  }
  LOG.warn('model call failed without an HTTP answer:', error instanceof Error ? error.message : String(error));
  return isAxiosError(error) ? new LiveCallError('model.serviceUnreachable') : new LiveCallError('model.callFailed', ['client']);
}

/** The first choice of a validated answer, or an invalid answer failure. */
function choiceOf(data: unknown): { choice: Choice; inputTokens: number; outputTokens: number } {
  const parsed = answerSchema.safeParse(data);
  const choice = parsed.success
    ? (parsed.data.final_result.choices.find((item) => item.index === 0) ?? parsed.data.final_result.choices[0])
    : undefined;
  if (!parsed.success || choice === undefined) {
    throw new LiveCallError('model.answerInvalid');
  }
  if (choice.finish_reason === 'content_filter') {
    throw new LiveCallError('model.replyFiltered');
  }
  const { usage } = parsed.data.final_result;
  return { choice, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
}

/** Tool calls with arguments that parse as JSON; anything else is an invalid answer (R7). */
function toolCallsOf(choice: Choice): ToolCall[] {
  return (choice.message.tool_calls ?? []).map((call) => {
    try {
      return { tool: call.function.name, input: JSON.parse(call.function.arguments) as unknown };
    } catch {
      throw new LiveCallError('model.answerInvalid');
    }
  });
}

/**
 * ModelPort on the orchestration service of the generative AI hub (AD-15). `destination` replaces the service binding
 * (tests point it at a local stand-in); without it the SDK uses the `aicore` binding.
 */
export class OrchestrationModelAdapter implements ModelPort {
  private readonly config: OrchestrationConfig;
  private readonly destination?: { url: string };

  constructor(config: OrchestrationConfig, destination?: { url: string }) {
    this.config = { ...config };
    this.destination = destination === undefined ? undefined : { ...destination };
  }

  async selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
    const messages: ChatMessage[] = [
      { role: 'system', content: request.task },
      { role: 'user', content: SELECTION_INSTRUCTION },
      ...transcriptMessages(request.transcript),
    ];
    const { choice, inputTokens, outputTokens } = choiceOf(await this.complete(messages, request.tools.map(functionTool), request.signal));
    const calls = toolCallsOf(choice);
    if (calls.length > 0) {
      return { value: { kind: 'TOOL_CALLS', calls }, inputTokens, outputTokens };
    }
    if (choice.finish_reason !== 'stop') {
      throw new LiveCallError('model.answerInvalid');
    }
    return { value: { kind: 'FINAL' }, inputTokens, outputTokens };
  }

  async phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
    const names = request.placeholders.map((name) => `{${name}}`).join(', ');
    const messages: ChatMessage[] = [
      { role: 'system', content: PHRASING_INSTRUCTION },
      { role: 'user', content: `${request.instruction}\nPlaceholders: ${names}` },
    ];
    const { choice, inputTokens, outputTokens } = choiceOf(await this.complete(messages, [], request.signal));
    const content = choice.message.content;
    if (
      (choice.message.tool_calls ?? []).length > 0 ||
      choice.finish_reason !== 'stop' ||
      typeof content !== 'string' ||
      content.trim() === ''
    ) {
      throw new LiveCallError('model.answerInvalid');
    }
    return { value: content, inputTokens, outputTokens };
  }

  /**
   * One intent of the list through one strict function tool (INT-01 plan, live request shape; Q2, R4). Only the
   * (masked) text and the intent list are sent (R8). Anything but exactly one classifyMessage call with an intent of
   * the list is an invalid answer (AC-18).
   */
  async classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
    const messages: ChatMessage[] = [
      { role: 'system', content: CLASSIFICATION_INSTRUCTION },
      { role: 'user', content: request.text },
    ];
    const { choice, inputTokens, outputTokens } = choiceOf(
      await this.complete(messages, [classificationTool(request.intents)], request.signal),
    );
    const calls = toolCallsOf(choice);
    const intentSchema = z.strictObject({ intent: z.enum(request.intents) });
    const parsed = calls.length === 1 && calls[0]?.tool === CLASSIFICATION_TOOL ? intentSchema.safeParse(calls[0].input) : undefined;
    if (parsed?.success !== true) {
      throw new LiveCallError('model.answerInvalid');
    }
    return { value: parsed.data.intent, inputTokens, outputTokens };
  }

  /** One completion request; returns the raw answer body. No retry (Q5). */
  private async complete(messages: ChatMessage[], tools: ChatCompletionTool[], signal: AbortSignal): Promise<unknown> {
    const moduleConfig: OrchestrationModuleConfig = {
      promptTemplating: {
        model: { name: this.config.modelName, params: { temperature: 0 } },
        ...(tools.length > 0 && { prompt: { tools } }),
      },
      filtering: filtering(),
    };
    const client = new OrchestrationClient(
      moduleConfig,
      { deploymentId: this.config.deploymentId, resourceGroup: this.config.resourceGroup },
      this.destination,
    );
    try {
      const response = await client.chatCompletion({ messages }, { signal });
      return response.rawResponse.data;
    } catch (error) {
      throw failureOf(error, signal);
    }
  }
}
