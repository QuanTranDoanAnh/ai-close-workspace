/**
 * Configuration of the generative AI hub (F-10 Q2, Q4, decision 3): read from cds.env.requires.generativeAiHub.
 * The binding is only checked to be present; its fields are never read. deploymentId and modelName come from the
 * local hybrid profile of the user. A mockServiceUrl (profile mock-model) stands in for the binding and wins over it;
 * the address is probed by the readiness check before a live run is created (F-11 Q9, decision 6; F-10 AC-15).
 */
import cds from '@sap/cds';
import type { OrchestrationConfig } from '../adapters/model/orchestration.adapter';

/** The complete configuration, or the names of the missing parts (AC-15). */
export type HubConfiguration = { ok: true; config: OrchestrationConfig; destination?: { url: string } } | { ok: false; missing: string[] };

const DEFAULT_RESOURCE_GROUP = 'default';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** The hub entry of cds.env.requires, or an empty record when it is absent. */
function hubEntry(): Record<string, unknown> {
  const entry = (cds.env.requires as unknown as Record<string, unknown>).generativeAiHub;
  return (entry !== null && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
}

/** Reads the hub configuration; names the binding or mock address, deploymentId and modelName when they are missing. */
export function hubConfiguration(): HubConfiguration {
  const hub = hubEntry();
  const bound = hub.credentials !== null && typeof hub.credentials === 'object';
  const mockServiceUrl = text(hub.mockServiceUrl);
  const deploymentId = text(hub.deploymentId);
  const modelName = text(hub.modelName);
  const missing = [
    ...(bound || mockServiceUrl !== undefined ? [] : ['binding generativeAiHub or mockServiceUrl']),
    ...(deploymentId === undefined ? ['deploymentId'] : []),
    ...(modelName === undefined ? ['modelName'] : []),
  ];
  if (missing.length > 0 || deploymentId === undefined || modelName === undefined) {
    return { ok: false, missing };
  }
  const config = { deploymentId, modelName, resourceGroup: text(hub.resourceGroup) ?? DEFAULT_RESOURCE_GROUP };
  return mockServiceUrl === undefined ? { ok: true, config } : { ok: true, config, destination: { url: mockServiceUrl } };
}
