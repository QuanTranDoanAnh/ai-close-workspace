/**
 * Recording procedure (architecture 5.4; F-10 tasks 8 and 10, Q3, Q7): runs steps 1 and 2 of the storyline on the live
 * adapter, keeps every model call, checks the storyline outcome, and writes the stored responses of the closing advisor
 * and the accruals agent only when the outcome holds and writing was asked for. Without writing it gives the run report
 * of a T3 spike run (Q8). The live port is wrapped, never changed; the replay adapter is never used.
 */
import fs from 'node:fs';
import cds from '@sap/cds';
import { STORYLINE_RESPONSES_FILE, parseStoredResponses } from '../adapters/model/replay.adapter';
import type { StoredResponse } from '../adapters/model/replay.adapter';
import type {
  ClassificationRequest,
  MessageIntent,
  ModelCallKey,
  ModelPort,
  ModelResponse,
  PhrasingRequest,
  ToolCall,
  ToolSelection,
  ToolSelectionRequest,
} from '../ports/model.port';
import { hubConfiguration } from './hub-config';
import { isModelCallFailure, phrasingPromptHash, selectionPromptHash } from './model-calls';
import { inTransaction, readSetting } from './records';
import type { Row } from './records';
import { startRun } from './run-start';
import type { StorylineDeviation, StorylineSnapshot } from './storyline-outcome';
import { checkStorylineOutcome } from './storyline-outcome';

const LOG = cds.log('recording');

/** The run of scenes 1 and 2: company code 1010, period 10/2026, the demo controller with 1010 and 1710. */
const STORYLINE_START = {
  companyCode: '1010',
  fiscalPeriod: '10/2026',
  goalText: 'Close October for company code 1010 and show me what is blocking',
  user: { id: 'controller', companyCodes: ['1010', '1710'] },
};

/** The consumers whose stored responses a recording of steps 1 and 2 replaces (Q7). */
const RECORDED_CONSUMERS = new Set(['CLOSING_ADVISOR', 'ACCRUALS']);

/** One model call of the run as the report and the stored responses need it. */
export interface RecordedCall {
  key: ModelCallKey;
  kind: 'selectTools' | 'phrase';
  promptHash: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Number of tool calls the model returned in this iteration (T3). */
  toolCallCount?: number;
  /** The raw tool calls as the model returned them, before validation (T3: schema adherence). */
  toolCalls?: ToolCall[];
  selection?: ToolSelection;
  phrasing?: string;
  /** The text key and arguments of a failed call. */
  failure?: { key: string; args: string[] };
}

/** The run report of a recording or spike run (AC-22, AC-23, AC-26). */
export interface RecordingReport {
  outcomeHolds: boolean;
  deviations: StorylineDeviation[];
  /** Milliseconds from the start until steps 1 and 2 have ended. */
  elapsedMs: number;
  /** Milliseconds to the first decision point (run WAITING_FOR_DECISION), when it was reached (AC-25). */
  firstDecisionMs?: number;
  model: string;
  written: boolean;
  calls: RecordedCall[];
}

export interface RecordingOptions {
  live: ModelPort;
  now: () => string;
  /** The stored responses file to replace entries in; default the delivered one. */
  outputFile?: string;
  write: boolean;
}

function failureText(error: unknown): { key: string; args: string[] } {
  return isModelCallFailure(error) ? error.text : { key: 'unknown', args: [] };
}

/** A ModelPort that passes every call to the live port and keeps key, prompt hash, latency, tokens and answer. */
class RecordingPort implements ModelPort {
  readonly calls: RecordedCall[] = [];

  constructor(private readonly live: ModelPort) {}

  async selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>> {
    const call: RecordedCall = { key: { ...request.key }, kind: 'selectTools', promptHash: selectionPromptHash(request), latencyMs: 0 };
    const response = await this.timed(call, () => this.live.selectTools(request));
    const value: unknown = response.value;
    if (value !== null && typeof value === 'object' && (value as { kind?: unknown }).kind === 'TOOL_CALLS') {
      const calls = (value as { calls?: unknown }).calls;
      call.toolCalls = Array.isArray(calls) ? (structuredClone(calls) as ToolCall[]) : [];
      call.toolCallCount = call.toolCalls.length;
    } else {
      call.toolCallCount = 0;
    }
    call.selection = structuredClone(response.value);
    return response;
  }

  async phrase(request: PhrasingRequest): Promise<ModelResponse<string>> {
    const call: RecordedCall = { key: { ...request.key }, kind: 'phrase', promptHash: phrasingPromptHash(request), latencyMs: 0 };
    const response = await this.timed(call, () => this.live.phrase(request));
    call.phrasing = response.value;
    return response;
  }

  /** Not part of the recorded storyline steps; passed to the live port unrecorded. */
  classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>> {
    return this.live.classify(request);
  }

  private async timed<T>(call: RecordedCall, work: () => Promise<ModelResponse<T>>): Promise<ModelResponse<T>> {
    this.calls.push(call);
    const began = Date.now();
    try {
      const response = await work();
      call.inputTokens = response.inputTokens;
      call.outputTokens = response.outputTokens;
      return response;
    } catch (error) {
      call.failure = failureText(error);
      throw error;
    } finally {
      call.latencyMs = Date.now() - began;
    }
  }
}

/** A replay stand-in that refuses every call: a recording run must never replay (AC-25). */
const NO_REPLAY: ModelPort = {
  selectTools: () => Promise.reject(new Error('A recording run does not replay stored responses.')),
  phrase: () => Promise.reject(new Error('A recording run does not replay stored responses.')),
  classify: () => Promise.reject(new Error('A recording run does not replay stored responses.')),
};

async function writeSetting(code: string, value: string | undefined): Promise<void> {
  await inTransaction(async () => {
    await cds.run(cds.ql.DELETE.from('closeworkspace.Settings').where({ code }));
    if (value !== undefined) {
      await cds.run(cds.ql.INSERT.into('closeworkspace.Settings').entries({ code, value }));
    }
  });
}

function amountText(value: unknown): string {
  return Number(value ?? 0).toFixed(2);
}

async function rows(entity: string, where?: Record<string, unknown>): Promise<Row[]> {
  const query = cds.ql.SELECT.from(entity);
  const result: unknown = await cds.run(where === undefined ? query : query.where(where));
  return Array.isArray(result) ? (result as Row[]) : [];
}

/** The storyline snapshot of a run: steps, posted documents, proposals, key figures and run status. */
async function snapshotOf(runId: string): Promise<StorylineSnapshot> {
  return inTransaction(async () => {
    const run = (await rows('closeworkspace.Runs', { ID: runId }))[0] ?? {};
    const steps = (await rows('closeworkspace.PlanSteps', { run_ID: runId })).sort((a, b) => Number(a.seqNo) - Number(b.seqNo));
    const journal = (await rows('sim.JournalEntries')).filter((row) => String(row.idempotencyKey ?? '').startsWith(`${runId}:`));
    const debitLines = journal.filter((row) => Number(row.debit ?? 0) > 0);
    const proposals = await rows('closeworkspace.Proposals', { run_ID: runId });
    return {
      stepStatuses: steps.map((step) => String(step.status)),
      postedDocuments: debitLines.map((row) => ({
        documentNumber: String(row.documentNumber),
        receipt: String(row.reference),
        amount: amountText(row.debit),
        postedBy: String(row.postedBy),
      })),
      proposals: proposals
        .map((row) => ({
          status: String(row.status),
          amount: amountText(row.amount),
          reasonCode: String(row.reasonCode),
          isAnomaly: Boolean(row.isAnomaly),
        }))
        .sort((a, b) => Number(a.amount) - Number(b.amount)),
      postingsAuto: Number(run.postingsAuto ?? 0),
      blockersNow: Number(run.blockersNow ?? 0),
      runStatus: String(run.status),
    };
  });
}

/** The stored response of a successful call, with the recording marker (AC-17, AC-23). */
function storedResponseOf(call: RecordedCall, recording: { model: string; recordedOn: string }): StoredResponse {
  return {
    consumer: call.key.consumer,
    stepSeqNo: call.key.stepSeqNo,
    callNo: call.key.callNo,
    recording,
    promptHash: call.promptHash,
    inputTokens: call.inputTokens ?? 0,
    outputTokens: call.outputTokens ?? 0,
    ...(call.kind === 'selectTools' ? { selection: call.selection } : { phrasing: call.phrasing }),
  };
}

function byKey(a: StoredResponse, b: StoredResponse): number {
  return a.stepSeqNo - b.stepSeqNo || a.consumer.localeCompare(b.consumer) || a.callNo - b.callNo;
}

/** Replaces the entries of steps 1 and 2 in the stored responses file; entries of other agents are kept. */
function writeStoredResponses(file: string, calls: RecordedCall[], model: string): void {
  const recording = { model, recordedOn: new Date().toISOString().slice(0, 10) };
  const existing: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  const kept = (Array.isArray(existing) ? (existing as { consumer?: unknown }[]) : []).filter(
    (entry) => !RECORDED_CONSUMERS.has(String(entry.consumer)),
  );
  const recorded = calls.map((call) => storedResponseOf(call, recording)).sort(byKey);
  const next = [...recorded, ...kept];
  parseStoredResponses(next);
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
}

/**
 * Runs steps 1 and 2 with SCRIPTED = false on the given live port and returns the run report. With `write`, and only
 * when the storyline outcome holds and every call succeeded, the stored responses of steps 1 and 2 are replaced
 * (AC-22, AC-23). SCRIPTED is restored afterwards.
 */
export async function recordStoryline(options: RecordingOptions): Promise<RecordingReport> {
  const hub = hubConfiguration();
  const model = hub.ok ? hub.config.modelName : '';
  const recorder = new RecordingPort(options.live);
  const previous = await inTransaction(() => readSetting('SCRIPTED'));
  await writeSetting('SCRIPTED', 'false');
  try {
    const began = Date.now();
    const { runId, settled } = await startRun(STORYLINE_START, {
      modelAdapters: { replay: NO_REPLAY, live: () => recorder },
      now: options.now,
    });
    await settled;
    const elapsedMs = Date.now() - began;
    const snapshot = await snapshotOf(runId);
    const deviations = checkStorylineOutcome(snapshot);
    const outcomeHolds = deviations.length === 0 && recorder.calls.every((call) => call.failure === undefined);
    const written = options.write && outcomeHolds;
    if (written) {
      writeStoredResponses(options.outputFile ?? STORYLINE_RESPONSES_FILE, recorder.calls, model);
    }
    LOG.info(`recording run: outcome ${outcomeHolds ? 'reached' : 'not reached'}, ${recorder.calls.length} model calls, ${elapsedMs} ms`);
    return {
      outcomeHolds,
      deviations,
      elapsedMs,
      ...(snapshot.runStatus === 'WAITING_FOR_DECISION' && { firstDecisionMs: elapsedMs }),
      model,
      written,
      calls: recorder.calls,
    };
  } finally {
    await writeSetting('SCRIPTED', previous);
  }
}
