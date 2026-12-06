/**
 * Readiness check of a live run (F-11 Q9, decision 1 option a, decision 6 option a): before a run is created it asks
 * the configured model service whether the deployment exists in the resource group and serves the model. Uses
 * Node's built-in fetch with one 10 s time limit for the whole check (AC-27). It sends no completion request and
 * counts nothing (R13). Only the status of a refusal is logged, never a body (SRV-15).
 */
import cds from '@sap/cds';
import { z } from 'zod';
import type { OrchestrationConfig } from './orchestration.adapter';

const LOG = cds.log('model');

const CHECK_TIMEOUT_MS = 10_000;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVICE_UNAVAILABLE = 503;

/** The result of the check: ready, or a refusal with the status and text of the refused start. */
export type ModelReadiness = { ok: true } | { ok: false; status: number; text: { key: string; args: string[] } };

/** Where the check asks: the model access of the run and the address of the model service. */
export interface ReadinessTarget {
  config: OrchestrationConfig;
  destination: { url: string };
}

/** The part of the model list answer the check uses. */
const modelListSchema = z.object({ resources: z.array(z.object({ model: z.string() })) });

/** No HTTP answer at all: refused, reset or timed out. */
class NoAnswer extends Error {}

function refusal(status: number, key: string, args: string[] = []): ModelReadiness {
  LOG.warn(`model readiness check refused the start with status ${status} (${key})`);
  return { ok: false, status, text: { key, args } };
}

function startCheckFailed(status: number): ModelReadiness {
  return refusal(HTTP_SERVICE_UNAVAILABLE, 'model.startCheckFailed', [String(status)]);
}

/** One GET to the model service in the resource group of the run; throws NoAnswer when no HTTP answer comes. */
async function lookup(target: ReadinessTarget, path: string, signal: AbortSignal): Promise<Response> {
  const base = target.destination.url.replace(/\/+$/, '');
  try {
    return await fetch(`${base}${path}`, {
      method: 'GET',
      headers: { 'AI-Resource-Group': target.config.resourceGroup, Accept: 'application/json' },
      signal,
    });
  } catch {
    throw new NoAnswer();
  }
}

/** After a 404 for the deployment: tells an unknown deployment from a resource group that is not allowed. */
async function missingDeployment(target: ReadinessTarget, signal: AbortSignal): Promise<ModelReadiness> {
  const { deploymentId, resourceGroup } = target.config;
  const group = await lookup(target, `/v2/admin/resourceGroups/${encodeURIComponent(resourceGroup)}`, signal);
  if (group.status === HTTP_NOT_FOUND) {
    return refusal(HTTP_BAD_REQUEST, 'model.resourceGroupNotAllowed', [deploymentId, resourceGroup]);
  }
  return group.status === HTTP_OK ? refusal(HTTP_BAD_REQUEST, 'model.deploymentNotFound', [deploymentId]) : startCheckFailed(group.status);
}

/** Whether the model list of the foundation models scenario names the model of the run. */
async function servedModel(target: ReadinessTarget, signal: AbortSignal): Promise<ModelReadiness> {
  const { deploymentId, modelName } = target.config;
  const models = await lookup(target, '/v2/lm/scenarios/foundation-models/models', signal);
  if (models.status !== HTTP_OK) {
    return startCheckFailed(models.status);
  }
  let body: unknown;
  try {
    body = await models.json();
  } catch {
    return startCheckFailed(models.status);
  }
  const parsed = modelListSchema.safeParse(body);
  if (!parsed.success) {
    return startCheckFailed(models.status);
  }
  return parsed.data.resources.some((resource) => resource.model === modelName)
    ? { ok: true }
    : refusal(HTTP_BAD_REQUEST, 'model.modelNotAvailable', [modelName, deploymentId]);
}

async function runChecks(target: ReadinessTarget, signal: AbortSignal): Promise<ModelReadiness> {
  const deployment = await lookup(target, `/v2/lm/deployments/${encodeURIComponent(target.config.deploymentId)}`, signal);
  if (deployment.status === HTTP_NOT_FOUND) {
    return missingDeployment(target, signal);
  }
  if (deployment.status !== HTTP_OK) {
    return startCheckFailed(deployment.status);
  }
  return servedModel(target, signal);
}

/** Asks the model service whether a live run can start (F-11 AC-9, AC-10, AC-12, AC-27). */
export async function checkModelReadiness(target: ReadinessTarget): Promise<ModelReadiness> {
  try {
    return await runChecks(target, AbortSignal.timeout(CHECK_TIMEOUT_MS));
  } catch (error) {
    if (error instanceof NoAnswer) {
      return refusal(HTTP_SERVICE_UNAVAILABLE, 'model.serviceUnreachableAtStart');
    }
    throw error;
  }
}
