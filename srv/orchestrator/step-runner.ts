/**
 * Step runner (architecture 5.2, 7.5; F-05 decisions 5 and 8): runs the agent of one plan step through the bounded
 * loop and records the step's end: status, one step-result or failure activity entry, COMPLETE_STEP, and the run status.
 * Every database access is its own root transaction; nothing is held open across a model or port call.
 */
import cds from '@sap/cds';
import { accrualsAgent } from '../agents/accruals/accruals.agent';
import { closingAdvisorAgent } from '../agents/closing-advisor/closing-advisor.agent';
import { bindPorts } from '../adapters/index';
import type { PortMode, Ports } from '../adapters/index';
import type { AgentGrant } from '../policy/permission-check';
import { stepOutcome } from '../policy/run-state';
import type { AgentDefinition, ToolContext } from '../ports/agent.port';
import type { ModelPort } from '../ports/model.port';
import { writeActivity } from './activity-writer';
import type { LoopResult } from './agent-loop';
import { runAgentLoop } from './agent-loop';
import { requestPosting } from './posting-requests';
import type { Row } from './records';
import { inTransaction, readAgent, readRun } from './records';
import { refreshRunStatus, setStepStatus } from './run-state';
import { renderText } from './texts';
import { writeTraceEvent } from './trace-writer';

const LOG = cds.log('orchestrator');

/** The agents of this build (decision 1); the others arrive with INT-06. */
const AGENTS: Readonly<Record<string, AgentDefinition>> = {
  CLOSING_ADVISOR: closingAdvisorAgent,
  ACCRUALS: accrualsAgent,
};

export interface StepInput {
  runId: string;
  seqNo: number;
  model: ModelPort;
  /** Replaces the agents' tool ports only (test seam, AC-27, AC-30). */
  ports?: Partial<Ports>;
  now: () => string;
}

interface StartedStep {
  run: Row;
  step: Row;
  grant: AgentGrant;
}

async function readStep(runId: string, seqNo: number): Promise<Row> {
  const step: unknown = await cds.run(cds.ql.SELECT.one.from('closeworkspace.PlanSteps').where({ run_ID: runId, seqNo }));
  if (!step || typeof step !== 'object') {
    throw new Error(`Close run ${runId} has no plan step ${String(seqNo)}`);
  }
  return step as Row;
}

/** Marks the step IN_PROGRESS and returns what the loop needs. */
function startStep(input: StepInput): Promise<StartedStep> {
  return inTransaction(async () => {
    const run = await readRun(input.runId);
    const step = await readStep(input.runId, input.seqNo);
    const grant = await readAgent(String(step.agent_code));
    await setStepStatus({ runId: input.runId, stepId: String(step.ID), status: 'IN_PROGRESS' });
    await refreshRunStatus(input.runId);
    return { run, step, grant };
  });
}

function contextOf(input: StepInput, run: Row): ToolContext {
  const ports = { ...bindPorts(String(run.mode) as PortMode), ...input.ports };
  return {
    run: { id: String(run.ID), companyCode: String(run.companyCode), fiscalPeriod: String(run.fiscalPeriod) },
    ledger: ports.ledger,
    closingTasks: ports.closingTasks,
    posting: { requestPosting },
    memory: new Map(),
    render: renderText,
    now: input.now,
  };
}

/** Runs the loop; an unexpected error fails the step in plain language instead of leaving it IN_PROGRESS (R7). */
async function loopOf(input: StepInput, started: StartedStep): Promise<{ agent?: AgentDefinition; result: LoopResult }> {
  const agent = AGENTS[started.grant.code];
  try {
    if (!agent) {
      throw new Error(`No agent definition for ${started.grant.code}`);
    }
    const result = await runAgentLoop({
      agent,
      context: contextOf(input, started.run),
      grant: started.grant,
      run: started.run,
      step: { id: String(started.step.ID), seqNo: input.seqNo },
      model: input.model,
    });
    return { agent, result };
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    LOG.error(`step ${String(input.seqNo)} of run ${input.runId} failed:`, cause);
    const text = renderText({ key: 'activity.toolFailed', args: [String(started.step.title ?? ''), cause] });
    return { agent, result: { ok: false, text } };
  }
}

/** Records the end of the step in one transaction (architecture 7.5; decisions 5 and 8). */
function finishStep(input: StepInput, started: StartedStep, agent: AgentDefinition | undefined, result: LoopResult): Promise<void> {
  const runId = input.runId;
  const stepId = String(started.step.ID);
  const agentCode = started.grant.code;
  const occurredAt = input.now();
  return inTransaction(async () => {
    if (!result.ok || !agent) {
      const text = result.ok ? '' : result.text;
      await writeActivity({ runId, stepId, agentCode, text, status: 'FAILED', occurredAt });
      await setStepStatus({ runId, stepId, status: 'FAILED' });
    } else {
      const text = renderText(agent.stepResult(result.results));
      await writeActivity({ runId, stepId, agentCode, text, status: 'DONE', occurredAt });
      await setStepStatus({ runId, stepId, status: stepOutcome({ failed: false, heldProposals: result.heldProposals }) });
      await writeTraceEvent({
        runId,
        occurredAt,
        actor: started.grant.technicalUser,
        actorType: 'AGENT',
        actionName: 'COMPLETE_STEP',
        text: { key: 'trace.completeStep', args: [String(started.step.title ?? '')] },
      });
    }
    await refreshRunStatus(runId);
  });
}

/** Runs one agent step of a run and records its end (exported for the step tests and a re-run, AC-17). */
export async function runAgentStep(input: StepInput): Promise<void> {
  const started = await startStep(input);
  const { agent, result } = await loopOf(input, started);
  await finishStep(input, started, agent, result);
}
