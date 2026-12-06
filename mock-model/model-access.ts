import type { MockDeployment, ModelAccess } from './model-replies';

/** One answer of the mock: status, JSON body, extra headers, and the call key (`""` when none is known). */
export interface Outcome {
  key: string;
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/** The request parts the model access checks read. */
export interface AccessRequest {
  method: string;
  path: string;
  resourceGroup: string | undefined;
  baseUrl: string;
}

const DEPLOYMENT_LOOKUP = /^\/v2\/lm\/deployments\/([A-Za-z0-9-]+)$/;
const RESOURCE_GROUP_LOOKUP = /^\/v2\/admin\/resourceGroups\/([A-Za-z0-9-]+)$/;
const MODEL_LIST = /^\/v2\/lm\/scenarios\/([A-Za-z0-9-]+)\/models$/;
const MODEL_SCENARIO = 'foundation-models';
const LOOKUP_CODES: Record<number, string> = { 400: 'BAD_REQUEST', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED' };
const MISSING_GROUP = 'The request names no resource group. Send the header AI-Resource-Group.';

/** An error answer of the completion path, in the F-10 shape. */
export function completionError(
  status: number,
  message: string,
  location = 'Mock model service',
  headers?: Record<string, string>,
): Outcome {
  return { key: '', status, body: { error: { request_id: 'mock-error', code: status, message, location } }, headers };
}

/** An error answer of a lookup path, in the shape of the model access API. */
function lookupError(status: number, message: string, path: string, headers?: Record<string, string>): Outcome {
  return {
    key: '',
    status,
    body: { error: { code: LOOKUP_CODES[status] ?? 'ERROR', message, requestId: 'mock-error', target: path } },
    headers,
  };
}

function found(body: unknown): Outcome {
  return { key: '', status: 200, body };
}

/** The deployment `id` in the resource group, or the refusal of the model access API. */
function deploymentIn(access: ModelAccess, id: string, resourceGroup: string): MockDeployment | { status: number; message: string } {
  const deployment = access.deployments.find((entry) => entry.id === id);
  if (deployment === undefined) {
    return { status: 404, message: `Deployment ${id} was not found.` };
  }
  if (deployment.resourceGroup !== resourceGroup) {
    return { status: 404, message: `Deployment ${id} does not belong to resource group ${resourceGroup}.` };
  }
  return deployment;
}

function isDeployment(value: MockDeployment | { status: number; message: string }): value is MockDeployment {
  return 'id' in value;
}

function resourceGroupLookup(access: ModelAccess, group: string, path: string): Outcome {
  return access.resourceGroups.includes(group)
    ? found({ resourceGroupId: group, status: 'PROVISIONED' })
    : lookupError(404, `Resource group ${group} was not found.`, path);
}

function deploymentLookup(access: ModelAccess, id: string, request: AccessRequest): Outcome {
  if (request.resourceGroup === undefined) {
    return lookupError(400, MISSING_GROUP, request.path);
  }
  const deployment = deploymentIn(access, id, request.resourceGroup);
  if (!isDeployment(deployment)) {
    return lookupError(deployment.status, deployment.message, request.path);
  }
  return found({
    id: deployment.id,
    deploymentUrl: `${request.baseUrl}/v2/inference/deployments/${deployment.id}`,
    scenarioId: 'orchestration',
    status: 'RUNNING',
    targetStatus: 'RUNNING',
  });
}

function modelList(access: ModelAccess, scenario: string, request: AccessRequest): Outcome {
  if (request.resourceGroup === undefined) {
    return lookupError(400, MISSING_GROUP, request.path);
  }
  if (scenario !== MODEL_SCENARIO) {
    return lookupError(404, `Scenario ${scenario} was not found.`, request.path);
  }
  const group = request.resourceGroup;
  const models = [
    ...new Set(access.deployments.filter((deployment) => deployment.resourceGroup === group).flatMap((deployment) => deployment.models)),
  ];
  return found({
    count: models.length,
    resources: models.map((model) => ({
      model,
      executableId: 'mock-executable',
      description: 'Synthetic model of the local model service.',
      versions: [],
    })),
  });
}

/** Whether the path is one of the three lookups: deployment, resource group or model list. */
export function isLookupPath(path: string): boolean {
  return DEPLOYMENT_LOOKUP.test(path) || RESOURCE_GROUP_LOOKUP.test(path) || MODEL_LIST.test(path);
}

/** Answers a lookup request; the path must satisfy `isLookupPath`. */
export function answerLookup(access: ModelAccess, request: AccessRequest): Outcome {
  if (request.method !== 'GET') {
    return lookupError(405, 'The lookup paths accept GET only.', request.path, { Allow: 'GET' });
  }
  const group = RESOURCE_GROUP_LOOKUP.exec(request.path)?.[1];
  if (group !== undefined) {
    return resourceGroupLookup(access, group, request.path);
  }
  const deploymentId = DEPLOYMENT_LOOKUP.exec(request.path)?.[1];
  if (deploymentId !== undefined) {
    return deploymentLookup(access, deploymentId, request);
  }
  return modelList(access, MODEL_LIST.exec(request.path)?.[1] ?? '', request);
}

/**
 * The checks of a completion request before its body is read: resource group header present (400), deployment known
 * (404), deployment in that resource group (404). Returns the deployment, or the refusal.
 */
export function checkCompletionAccess(
  access: ModelAccess,
  deploymentId: string,
  resourceGroup: string | undefined,
): MockDeployment | Outcome {
  if (resourceGroup === undefined) {
    return completionError(400, MISSING_GROUP);
  }
  const deployment = deploymentIn(access, deploymentId, resourceGroup);
  return isDeployment(deployment) ? deployment : completionError(deployment.status, deployment.message);
}

/** The refusal of a completion request whose model the deployment does not serve, if so (400, `LLM Module`). */
export function checkModelServed(deployment: MockDeployment, modelName: unknown): Outcome | undefined {
  const name = typeof modelName === 'string' ? modelName : '';
  if (deployment.models.includes(name)) {
    return undefined;
  }
  return completionError(
    400,
    `Model name must be one of [${deployment.models.join(', ')}]; model ${name} is not served by deployment ${deployment.id}.`,
    'LLM Module',
  );
}
