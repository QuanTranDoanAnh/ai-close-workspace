/** Reads of runs, agents, settings and proposals for the orchestrator, and its transaction helper. */
import cds from '@sap/cds';
import type { AgentGrant } from '../policy/permission-check';
import { requestError } from './texts';

export type Row = Record<string, unknown>;

/**
 * Runs the work in a new root transaction, committed when it resolves. The orchestrator never uses the
 * request's transaction, so that a status committed before a port call survives a later failure (R7).
 */
export function inTransaction<T>(work: () => Promise<T>): Promise<T> {
  return cds.tx(() => work()) as unknown as Promise<T>;
}

async function readOne(entity: string, where: Record<string, unknown>): Promise<Row | undefined> {
  const row: unknown = await cds.run(cds.ql.SELECT.one.from(entity).where(where));
  return row && typeof row === 'object' ? (row as Row) : undefined;
}

/** The run; refused with 404 when it does not exist. */
export async function readRun(runId: string): Promise<Row> {
  const run = await readOne('closeworkspace.Runs', { ID: runId });
  if (!run) {
    throw requestError(404, { key: 'run.notFound', args: [runId] });
  }
  return run;
}

/** The agent's grants; refused with 404 when the agent does not exist. */
export async function readAgent(code: string): Promise<AgentGrant> {
  const agent = await readOne('closeworkspace.Agents', { code });
  if (!agent) {
    throw requestError(404, { key: 'agent.notFound', args: [code] });
  }
  return {
    code: String(agent.code),
    technicalUser: String(agent.technicalUser ?? ''),
    allowedActions: String(agent.allowedActions ?? ''),
    companyCodes: String(agent.companyCodes ?? ''),
  };
}

/** The technical users of all agents (R3: none of them may decide). */
export async function readTechnicalUsers(): Promise<string[]> {
  const rows: unknown = await cds.run(cds.ql.SELECT.from('closeworkspace.Agents').columns('technicalUser'));
  return Array.isArray(rows) ? (rows as Row[]).map((row) => String(row.technicalUser ?? '')).filter((user) => user !== '') : [];
}

/** The value of a setting, or undefined when it is missing. */
export async function readSetting(code: string): Promise<string | undefined> {
  const row = await readOne('closeworkspace.Settings', { code });
  return typeof row?.value === 'string' ? row.value : undefined;
}

/** A proposal, or undefined. */
export function readProposal(id: string): Promise<Row | undefined> {
  return readOne('closeworkspace.Proposals', { ID: id });
}

/** The proposal of an earlier held request with the same run, agent and source reference (R6). */
export function findHeldProposal(runId: string, agentCode: string, reference: string): Promise<Row | undefined> {
  return readOne('closeworkspace.Proposals', { run_ID: runId, agent_code: agentCode, reference });
}

/** A decimal as the two-decimal string of the request (R4). */
export function amountText(value: unknown): string {
  return typeof value === 'number' ? value.toFixed(2) : String(value ?? '');
}
