import fs from 'node:fs';
import path from 'node:path';
import type { MessageIntent } from '../../srv/ports/model.port';
import { ROOT } from './model';
import type { Row } from './seed';
import { readRows } from './seed';

/**
 * Helpers of the INT-01 tests of the conversation: send a message through the sendMessage action, read what it left
 * behind, wait for the agent work of a run started by a message, and read the shared example list of the
 * classification (plan, "Shared example list"). Every model call is answered by the replay adapter or a local mock.
 */

export const SERVICE = '/odata/v4/workspace';
export const SEND_MESSAGE = `${SERVICE}/sendMessage`;

export const CONTROLLER_USER = { auth: { username: 'controller', password: '' } };
export const VIEWER_USER = { auth: { username: 'viewer', password: '' } };
/** The mocked user with the role Auditor only (package.json, INT-01 AC-30). */
export const AUDITOR_USER = { auth: { username: 'auditor', password: '' } };
/** A mocked user of CAP's defaults without the role Controller. */
export const ALICE_USER = { auth: { username: 'alice', password: '' } };

/** The seeded September run (completed) of F-02. */
export const SEPTEMBER_RUN = '000000b0-0000-4000-8000-000000000002';
export const SEPTEMBER_TITLE = 'Close September 2026 for company code 1010';
/** The title AC-4 requires for the run of the storyline goal (D9). */
export const OCTOBER_TITLE = 'Close October 2026 for company code 1010';

/** The shared example list next to the replay adapter (plan; Q4, D7, D10). */
export const MESSAGE_EXAMPLES_FILE = path.join(ROOT, 'srv', 'adapters', 'model', 'message-examples.json');

export interface MessageExamples {
  note: string;
  threshold: number;
  tokens: { inputTokens: number; outputTokens: number };
  examples: { intent: MessageIntent; text: string }[];
}

/** Reads the shared example list; fails while the file does not exist. */
export function readMessageExamples(): MessageExamples {
  return JSON.parse(fs.readFileSync(MESSAGE_EXAMPLES_FILE, 'utf8')) as MessageExamples;
}

/** The answer of one sendMessage call: status, the returned record, and the error text of a refusal. */
export interface SendResult {
  status: number;
  data: Row;
  message: string;
  durationMs: number;
}

/** A mocked user as the request configuration of cds.test. */
export interface TestUser {
  auth: { username: string; password: string };
}

type Post = (url: string, body: unknown, config: TestUser) => Promise<{ status: number; data: unknown }>;

/** The error text of a refused request, from the OData error body or the error itself. */
function errorText(error: unknown): string {
  const failure = error as { message?: unknown; response?: { data?: { error?: { message?: unknown } } } };
  const fromBody = failure.response?.data?.error?.message;
  return String(fromBody ?? failure.message ?? '');
}

function errorStatus(error: unknown): number {
  const failure = error as { status?: number; response?: { status?: number } };
  return failure.status ?? failure.response?.status ?? 0;
}

/** Calls sendMessage; `runID` null means no run is selected. Never throws: a refusal is returned with its status. */
export async function sendMessage(
  post: Post,
  text: unknown,
  runID: string | null = null,
  user: TestUser = CONTROLLER_USER,
): Promise<SendResult> {
  const began = Date.now();
  try {
    const response = await post(SEND_MESSAGE, { runID, text }, user);
    return { status: response.status, data: (response.data ?? {}) as Row, message: '', durationMs: Date.now() - began };
  } catch (error) {
    return { status: errorStatus(error), data: {}, message: errorText(error), durationMs: Date.now() - began };
  }
}

/** IDs of all runs. */
export async function runIds(): Promise<string[]> {
  return (await readRows('closeworkspace.Runs')).map((row) => String(row.ID));
}

/** The runs that are not in `before`. */
export async function runsSince(before: string[]): Promise<Row[]> {
  return (await readRows('closeworkspace.Runs')).filter((row) => !before.includes(String(row.ID)));
}

/** The one run created since `before`; fails when there is none or more than one. */
export async function onlyNewRun(before: string[]): Promise<Row> {
  const created = await runsSince(before);
  if (created.length !== 1) {
    throw new Error(`Expected exactly one new run, found ${created.length}`);
  }
  return created[0] as Row;
}

/** The messages of a run's thread by seqNo. */
export async function threadOf(runId: string): Promise<Row[]> {
  const rows = await readRows('closeworkspace.Messages', { run_ID: runId });
  return [...rows].sort((a, b) => Number(a.seqNo) - Number(b.seqNo));
}

/** Counts of everything a start creates, for the "nothing starts" checks of INT-01. */
export async function startFootprint(): Promise<{ runs: number; steps: number; events: number; messages: number; journal: number }> {
  return {
    runs: (await readRows('closeworkspace.Runs')).length,
    steps: (await readRows('closeworkspace.PlanSteps')).length,
    events: (await readRows('closeworkspace.TraceEvents')).length,
    messages: (await readRows('closeworkspace.Messages')).length,
    journal: (await readRows('sim.JournalEntries')).length,
  };
}

/** The CONVERSATION usage counted without a run (Q6): calls and tokens summed over the rows without run. */
export async function runlessConversationUsage(): Promise<{ calls: number; inputTokens: number; outputTokens: number }> {
  const rows = (await readRows('closeworkspace.ModelUsageStats', { consumer: 'CONVERSATION' })).filter(
    (row) => row.run_ID === null || row.run_ID === undefined,
  );
  return rows.reduce<{ calls: number; inputTokens: number; outputTokens: number }>(
    (sum, row) => ({
      calls: sum.calls + Number(row.calls ?? 0),
      inputTokens: sum.inputTokens + Number(row.inputTokens ?? 0),
      outputTokens: sum.outputTokens + Number(row.outputTokens ?? 0),
    }),
    { calls: 0, inputTokens: 0, outputTokens: 0 },
  );
}

/** All ModelUsageStats rows, as a snapshot to compare. */
export async function usageSnapshot(): Promise<string> {
  const rows = await readRows('closeworkspace.ModelUsageStats');
  return JSON.stringify(
    rows
      .map((row) => [row.run_ID ?? null, row.consumer, Number(row.calls), Number(row.inputTokens), Number(row.outputTokens)])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  );
}

const SETTLED_RUN = ['WAITING_FOR_DECISION', 'COMPLETED', 'FAILED'];
const BUSY_STEP = ['IN_PROGRESS'];

/**
 * Waits until the agent work of a run started by a message has ended: the run is no longer PLANNING or RUNNING and no
 * step is IN_PROGRESS. A run started from the conversation gives the test no `settled` promise, so it is polled.
 */
export async function waitForAgentWork(runId: string, timeoutMs = 40_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = (await readRows('closeworkspace.Runs', { ID: runId }))[0];
    const steps = await readRows('closeworkspace.PlanSteps', { run_ID: runId });
    const stepsBusy = steps.some((step) => BUSY_STEP.includes(String(step.status)));
    const stepsStarted = steps.filter((step) => Number(step.seqNo) <= 2).every((step) => step.status !== 'NOT_STARTED');
    if (run !== undefined && SETTLED_RUN.includes(String(run.status)) && !stepsBusy && stepsStarted) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The agent work of run ${runId} did not end within ${timeoutMs} ms`);
}

/** Waits for the agent work of every run created since `before`. */
export async function waitForNewRuns(before: string[]): Promise<void> {
  for (const run of await runsSince(before)) {
    await waitForAgentWork(String(run.ID));
  }
}

/** The digit sequences of a text, for example ['1010', '10', '2026'] for "1010 in 10/2026". */
export function digitSequences(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

/** UUID, e-mail address and ISO time stamp patterns that must not reach a model (INT-01 AC-28, R8). */
export const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export const EMAIL_PATTERN = /\S+@\S+/;
export const TIMESTAMP_PATTERN = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
