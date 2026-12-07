/**
 * Conversation handler (architecture 5.2, 9; INT-01): a typed message is classified once by the model into one of
 * the message intents and nothing else (Q2, R4). With no run selected, a close request starts a run for the company
 * code and period read from the typed text or taken from the defaults (Q1), if the start scope allows it (Q3, Q9,
 * R9); an out-of-scope message gets a plain reply. Typed text never executes a decision (R11): every other intent
 * gets a reply only. A failed classification starts nothing and says why (R7).
 */
import cds from '@sap/cds';
import type { ModelAdapters } from '../adapters/model/index';
import { extractGoalValues } from '../policy/goal-values';
import { maskPersonalData } from '../policy/personal-data';
import type { RunStatus } from '../policy/run-state';
import type { StartDecision, StartScopeInput } from '../policy/start-scope';
import { decideStart } from '../policy/start-scope';
import type { MessageIntent, ModelPort } from '../ports/model.port';
import { AGENT_LIMITS, callClassification } from '../orchestrator/model-calls';
import { countModelCall } from '../orchestrator/model-usage';
import { inTransaction, readRun, readSetting } from '../orchestrator/records';
import { resolveModelPort, startRun } from '../orchestrator/run-start';
import { renderText, requestError } from '../orchestrator/texts';
import { classificationFailure, portRefusal, refusalReply, runStartedReply } from './replies';

/** The longest message and the longest goal text a run stores (Q11; Messages.text, Runs.goalText). */
const MESSAGE_MAX_LENGTH = 2000;
const GOAL_TEXT_MAX_LENGTH = 500;
const HTTP_BAD_REQUEST = 400;

/** The sender of a message: user ID and the company codes of the role attribute (R9). */
export interface MessageSender {
  id: string;
  companyCodes: string[];
}

export interface MessageInput {
  /** The selected run; empty when no run is selected (architecture 9). */
  runId?: string | null;
  text: unknown;
  user: MessageSender;
}

/** The assistant reply as a Messages record: stored (seq 2 of a new run) or transient (no run, no seqNo; Q6, D6). */
export interface MessageReply {
  ID: string;
  run_ID: string | null;
  seqNo: number | null;
  role: 'ASSISTANT';
  text: string;
  intent: null;
  isQuickDecision: boolean;
}

/** Test seam: other model adapters, as for the start of a run. */
export interface MessageOptions {
  modelAdapters?: ModelAdapters;
}

interface Classified {
  intent: MessageIntent;
  tokens: { input: number; output: number };
}

/** The typed text, refused with 400 when it is missing, blank or longer than 2,000 characters (AC-22, AC-39). */
function validText(text: unknown): string {
  if (typeof text !== 'string' || text.trim() === '') {
    throw requestError(HTTP_BAD_REQUEST, { key: 'conversation.textRequired', args: [] });
  }
  if (text.length > MESSAGE_MAX_LENGTH) {
    throw requestError(HTTP_BAD_REQUEST, { key: 'conversation.textTooLong', args: [String(MESSAGE_MAX_LENGTH)] });
  }
  return text;
}

function transient(text: string): MessageReply {
  return { ID: cds.utils.uuid(), run_ID: null, seqNo: null, role: 'ASSISTANT', text, intent: null, isQuickDecision: false };
}

/** Resolves the model port and classifies the masked text once (Q10, R8); failures are reworded for a message (D1, D2). */
async function classify(text: string, options: MessageOptions): Promise<{ port: ModelPort; classified: Classified }> {
  let port: ModelPort;
  try {
    port = await resolveModelPort(options.modelAdapters);
  } catch (error) {
    throw portRefusal(error);
  }
  try {
    const answer = await callClassification(port, maskPersonalData(text), AGENT_LIMITS.modelCallMs);
    return { port, classified: { intent: answer.value, tokens: { input: answer.inputTokens, output: answer.outputTokens } } };
  } catch (error) {
    throw classificationFailure(error);
  }
}

/** A reply that starts nothing; the classification is counted without a run (Q6). */
async function replyWithoutRun(classified: Classified, text: string): Promise<MessageReply> {
  await countModelCall(undefined, 'CONVERSATION', classified.tokens);
  return transient(text);
}

/** The settings the start decision needs: the defaults, which are also the closable scope (Q1, D5). */
async function readDefaults(): Promise<StartScopeInput['defaults']> {
  const [companyCode, fiscalPeriod] = await inTransaction(() =>
    Promise.all([readSetting('DEFAULT_COMPANY_CODE'), readSetting('DEFAULT_FISCAL_PERIOD')]),
  );
  if (companyCode === undefined || fiscalPeriod === undefined) {
    throw new Error('The settings DEFAULT_COMPANY_CODE and DEFAULT_FISCAL_PERIOD are required to start a run from the conversation.');
  }
  return { companyCode, fiscalPeriod };
}

/** The runs to check for Q9; the start decision ignores the COMPLETED and FAILED ones. */
async function readUnfinishedRuns(): Promise<StartScopeInput['unfinishedRuns']> {
  const rows = (await inTransaction(() =>
    cds.run(cds.ql.SELECT.from('closeworkspace.Runs').columns('ID', 'title', 'companyCode', 'fiscalPeriod', 'status')),
  )) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.ID),
    title: String(row.title ?? ''),
    companyCode: String(row.companyCode ?? ''),
    fiscalPeriod: String(row.fiscalPeriod ?? ''),
    status: String(row.status) as RunStatus,
  }));
}

/** Starts the run with the typed message and the template reply as seq 1 and 2; counts the classification under it. */
async function startFromMessage(
  decision: Extract<StartDecision, { kind: 'START' }>,
  text: string,
  context: { user: MessageSender; port: ModelPort; classified: Classified },
): Promise<MessageReply> {
  const reply = { ...transient(runStartedReply(decision)), seqNo: 2 };
  const { runId } = await startRun(
    {
      companyCode: decision.companyCode,
      fiscalPeriod: decision.fiscalPeriod,
      goalText: text.slice(0, GOAL_TEXT_MAX_LENGTH),
      user: context.user,
      messages: [
        { role: 'USER', text, intent: 'START_CLOSE_RUN' },
        { ID: reply.ID, role: 'ASSISTANT', text: reply.text },
      ],
    },
    { model: context.port },
  );
  await countModelCall(runId, 'CONVERSATION', context.classified.tokens);
  return { ...reply, run_ID: runId };
}

/** A close request with no run selected: start, or a plain refusal (Q1 to Q3, Q9; R4, R9). */
async function closeRequest(text: string, user: MessageSender, port: ModelPort, classified: Classified): Promise<MessageReply> {
  const defaults = await readDefaults();
  const decision = decideStart({
    extracted: extractGoalValues(text, defaults.fiscalPeriod),
    defaults,
    userCompanyCodes: user.companyCodes,
    unfinishedRuns: await readUnfinishedRuns(),
  });
  if (decision.kind === 'REFUSE') {
    return replyWithoutRun(classified, refusalReply(decision));
  }
  return startFromMessage(decision, text, { user, port, classified });
}

/** Answers one typed message (architecture 9, sendMessage). Refusals and failures throw a RequestError. */
export async function handleMessage(input: MessageInput, options: MessageOptions = {}): Promise<MessageReply> {
  const text = validText(input.text);
  const runId = typeof input.runId === 'string' && input.runId !== '' ? input.runId : undefined;
  if (runId !== undefined) {
    await inTransaction(() => readRun(runId));
  }
  const { port, classified } = await classify(text, options);
  if (runId !== undefined) {
    // Q5 b, D6: no thread writes and no start while a run is selected
    const key = classified.intent === 'START_CLOSE_RUN' ? 'conversation.chooseNewFirst' : 'conversation.notAvailableYet';
    return replyWithoutRun(classified, renderText({ key, args: [] }));
  }
  switch (classified.intent) {
    case 'START_CLOSE_RUN':
      return closeRequest(text, input.user, port, classified);
    case 'OUT_OF_SCOPE':
      return replyWithoutRun(classified, renderText({ key: 'conversation.outOfScope', args: [] }));
    default:
      // Q5 d, R11: a request about a run, also a typed decision, gets a reply only
      return replyWithoutRun(classified, renderText({ key: 'conversation.selectRunFirst', args: [] }));
  }
}
