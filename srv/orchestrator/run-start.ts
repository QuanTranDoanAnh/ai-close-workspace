/**
 * Start of a close run (architecture 5.2, 7.1, 9; F-05 decision 1; F-10 Q4): stores the run, its five plan steps and
 * START_RUN in one transaction, returns, and runs steps 1 and 2 together in the background.
 *
 * The background work starts with setImmediate, not cds.spawn: cds.spawn runs its job inside one root transaction,
 * which would hold the single connection of in-memory SQLite for the whole step while every write of the step opens
 * its own root transaction. Here each database access is a short root transaction of its own (inTransaction).
 */
import cds from '@sap/cds';
import { bindModelPort, defaultModelAdapters } from '../adapters/model/index';
import type { ModelAdapters } from '../adapters/model/index';
import { bindPorts } from '../adapters/index';
import type { PortMode, Ports } from '../adapters/index';
import { countBlockers } from '../impact/key-figures';
import { snapshotForController } from '../policy/permission-check';
import type { MessageIntent, ModelPort } from '../ports/model.port';
import { hubConfiguration } from './hub-config';
import { PLAN_TEMPLATE } from './plan-template';
import { inTransaction, readSetting } from './records';
import { applyKeyFigureEvent } from './run-figures';
import { refreshRunStatus } from './run-state';
import { runAgentStep } from './step-runner';
import { periodName, renderText, requestError } from './texts';
import { writeTraceEvent } from './trace-writer';

const LOG = cds.log('orchestrator');

/** A message of the run's thread written with the run (INT-01 AC-6): seq 1, 2, ... in the given order. */
export interface StartMessage {
  /** The ID to store the message under; a new one when absent. */
  ID?: string;
  role: 'USER' | 'ASSISTANT';
  text: string;
  intent?: MessageIntent;
}

export interface StartInput {
  companyCode: string;
  fiscalPeriod: string;
  goalText: string;
  user: { id: string; companyCodes: string[] };
  /** The first messages of the thread, stored in the run's own transaction (INT-01 plan task 8). */
  messages?: StartMessage[];
}

/** Test seams: other model adapters (AC-9, AC-14), other tool ports for the agents (AC-27, AC-30), a fixed clock. */
export interface StartOptions {
  modelAdapters?: ModelAdapters;
  /** A model port the caller has already resolved (INT-01: the conversation), so that the readiness check runs once. */
  model?: ModelPort;
  /** Replaces only the agents' tool ports; blocker counts and posting requests keep bindPorts(run.mode). */
  ports?: Partial<Ports>;
  now?: () => string;
}

function systemNow(): string {
  return new Date().toISOString();
}

async function openClosingTasks(mode: PortMode, input: StartInput): Promise<number> {
  const tasks = await bindPorts(mode).closingTasks.listClosingTasks(input.companyCode, input.fiscalPeriod);
  return tasks.filter((task) => task.isOpen).length;
}

/** Writes the first messages of a new run's thread, numbered from 1 (INT-01 AC-6). */
async function writeMessages(runId: string, messages: StartMessage[]): Promise<void> {
  if (messages.length === 0) {
    return;
  }
  await cds.run(
    cds.ql.INSERT.into('closeworkspace.Messages').entries(
      messages.map((message, index) => ({
        ID: message.ID ?? cds.utils.uuid(),
        run_ID: runId,
        seqNo: index + 1,
        role: message.role,
        text: message.text,
        intent: message.intent ?? null,
      })),
    ),
  );
}

/** Stores run, plan and START_RUN, then sets the run RUNNING (one transaction). */
function createRun(input: StartInput, now: string): Promise<string> {
  return inTransaction(async () => {
    const ID = cds.utils.uuid();
    const mode: PortMode = (await readSetting('MODE')) === 'LIVE' ? 'LIVE' : 'SIMULATED';
    const blockers = countBlockers({ pendingProposals: 0, openHandoffs: 0, openClosingTasks: await openClosingTasks(mode, input) });
    const title = renderText({ key: 'run.title', args: [periodName(input.fiscalPeriod), input.companyCode] });
    await cds.run(
      cds.ql.INSERT.into('closeworkspace.Runs').entries({
        ID,
        title,
        goalText: input.goalText,
        scenario: 'CLOSE_STATUS',
        companyCode: input.companyCode,
        fiscalPeriod: input.fiscalPeriod,
        mode,
        status: 'PLANNING',
        startedBy: input.user.id,
        authSnapshot: snapshotForController(input.user.id, input.user.companyCodes),
        blockersAtStart: blockers,
        blockersNow: blockers,
      }),
    );
    await cds.run(
      cds.ql.INSERT.into('closeworkspace.PlanSteps').entries(
        PLAN_TEMPLATE.map((step) => ({
          ID: cds.utils.uuid(),
          run_ID: ID,
          seqNo: step.seqNo,
          title: renderText({ key: step.titleKey, args: [] }),
          agent_code: step.agentCode,
          status: 'NOT_STARTED',
        })),
      ),
    );
    await writeMessages(ID, input.messages ?? []);
    await writeTraceEvent({
      runId: ID,
      occurredAt: now,
      actor: input.user.id,
      actorType: 'HUMAN',
      actionName: 'START_RUN',
      text: { key: 'trace.startRun', args: [title] },
    });
    await cds.run(cds.ql.UPDATE.entity('closeworkspace.Runs').set({ status: 'RUNNING' }).where({ ID }));
    await applyKeyFigureEvent(ID, 'STATE_CHANGED');
    return ID;
  });
}

/** Runs the steps that start with the run together; a failed step does not stop the others (decision 5). */
async function runStartingSteps(runId: string, model: ModelPort, options: StartOptions, now: () => string): Promise<void> {
  const steps = PLAN_TEMPLATE.filter((step) => step.startsAtRunStart);
  const results = await Promise.allSettled(
    steps.map((step) => runAgentStep({ runId, seqNo: step.seqNo, model, ports: options.ports, now })),
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      LOG.error(`a step of run ${runId} could not be recorded:`, result.reason);
    }
  }
  await inTransaction(() => refreshRunStatus(runId));
}

/** Whether the run is scripted: SCRIPTED must be exactly 'true' or 'false' (F-10 Q4); refused with 400 otherwise. */
function parseScripted(value: string | undefined): boolean {
  if (value === 'true' || value === 'false') {
    return value === 'true';
  }
  throw requestError(400, { key: 'setting.scriptedInvalid', args: [] });
}

/**
 * The model port of the run (AD-07, AD-15): replay when scripted; otherwise the live adapter, which needs a complete
 * hub configuration (AC-15) and, when the adapters can check it, a model service that is ready (F-11 Q9). Refuses
 * before anything is written; the live factory and the readiness check are never called when scripted (F-11 AC-22).
 */
async function modelPortOf(scripted: boolean, adapters: ModelAdapters | undefined): Promise<ModelPort> {
  if (scripted) {
    return bindModelPort(true, adapters ?? defaultModelAdapters());
  }
  const hub = hubConfiguration();
  if (!hub.ok) {
    throw requestError(400, { key: 'model.hubNotConfigured', args: [hub.missing.join(', ')] });
  }
  const live = adapters ?? defaultModelAdapters({ config: hub.config, destination: hub.destination });
  if (live.ready !== undefined) {
    const readiness = await live.ready();
    if (!readiness.ok) {
      throw requestError(readiness.status, readiness.text);
    }
  }
  return bindModelPort(false, live);
}

/**
 * The model port as a run would get it (INT-01 plan task 8): reads SCRIPTED, then replay or the checked live adapter.
 * Refuses with a RequestError that carries the text of the cause; nothing is written.
 */
export async function resolveModelPort(adapters?: ModelAdapters): Promise<ModelPort> {
  const scripted = parseScripted(await inTransaction(() => readSetting('SCRIPTED')));
  return modelPortOf(scripted, adapters);
}

/**
 * Starts a close run. Refused with 400 unless setting SCRIPTED is 'true' or 'false', and for 'false' unless the hub is
 * configured (F-10 Q4) and the readiness check, when there is one, passes (F-11 Q9); nothing is written then. Returns once run and plan are stored; `settled` resolves after steps
 * 1 and 2 have ended and never rejects.
 */
export async function startRun(input: StartInput, options: StartOptions = {}): Promise<{ runId: string; settled: Promise<void> }> {
  const now = options.now ?? systemNow;
  const model = options.model ?? (await resolveModelPort(options.modelAdapters));
  const runId = await createRun(input, now());
  const settled = new Promise<void>((resolve) => {
    setImmediate(() => {
      runStartingSteps(runId, model, options, now).then(resolve, (error: unknown) => {
        LOG.error(`the agent work of run ${runId} ended with an error:`, error);
        resolve();
      });
    });
  });
  return { runId, settled };
}
