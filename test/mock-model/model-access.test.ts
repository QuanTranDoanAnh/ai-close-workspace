import type { MockModel } from '../../mock-model/server';
import type { DirectAnswer } from '../helpers/mock-model';
import { MOCK_CONFIG, asAnswer, completionPath, lookupsOf, sendCompletion, sendToMock, startMock } from '../helpers/mock-model';

/**
 * F-11 tests of the model access checks of the mock model service: the three lookups of the model access API
 * (deployment, resource group, model list) and the checks of every completion request, with the statuses of the
 * plan's AC-29 table. Every request is sent directly to a mock the test starts on 127.0.0.1 (AC-25).
 */

const DEPLOYMENT_PATH = (id: string): string => `/v2/lm/deployments/${id}`;
const RESOURCE_GROUP_PATH = (group: string): string => `/v2/admin/resourceGroups/${group}`;
const MODELS_PATH = '/v2/lm/scenarios/foundation-models/models';

/** The error message of an answer, in either error body shape (lookup or completion). */
function errorMessage(answer: DirectAnswer): string {
  const error = (answer.body as { error?: { message?: unknown } } | undefined)?.error;
  return String(error?.message ?? '');
}

/** The model names of a model list answer. */
function modelsOf(answer: DirectAnswer): string[] {
  const resources = (answer.body as { resources?: { model?: unknown }[] } | undefined)?.resources ?? [];
  return resources.map((resource) => String(resource.model));
}

let mock: MockModel;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});

afterAll(async () => {
  await mock.close();
});

describe('mock model service: the status of each model access case equals the plan table (F-11 AC-29)', () => {
  /** The plan's AC-29 table: case, request, status (decisions 1 to 3). */
  const TABLE: [string, () => Promise<DirectAnswer>, number][] = [
    ['unknown deployment, lookup', () => sendToMock(mock.url, DEPLOYMENT_PATH('unknown-deployment')), 404],
    ['unknown deployment, completion', () => sendCompletion(mock.url, 'ACCRUALS/2/1', { deploymentId: 'unknown-deployment' }), 404],
    [
      'known deployment from resource group other, lookup',
      () => sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), { resourceGroup: 'other' }),
      404,
    ],
    [
      'known deployment from resource group other, completion',
      () => sendCompletion(mock.url, 'ACCRUALS/2/1', { resourceGroup: 'other' }),
      404,
    ],
    ['resource group unknown', () => sendToMock(mock.url, RESOURCE_GROUP_PATH('other')), 404],
    ['missing resource group, lookup', () => sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), { resourceGroup: null }), 400],
    ['missing resource group, completion', () => sendCompletion(mock.url, 'ACCRUALS/2/1', { resourceGroup: null }), 400],
    ['model not served, completion', () => sendCompletion(mock.url, 'ACCRUALS/2/1', { modelName: 'other-model' }), 400],
    ['model not served, model list', () => sendToMock(mock.url, MODELS_PATH), 200],
  ];

  it.each(TABLE)('answers the case "%s" with the status of the plan table (F-11 AC-29, R7)', async (_case, request, status) => {
    expect((await request()).status).toBe(status);
  });
});

describe('mock model service: model access lookups (F-11 AC-9 to AC-12)', () => {
  it('answers the lookup of mock-deployment in resource group default with 200 and status RUNNING (F-11 AC-9)', async () => {
    const answer = await sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId));
    expect([answer.status, (answer.body as { status?: unknown } | undefined)?.status]).toEqual([200, 'RUNNING']);
  });

  it('answers the lookup of unknown-deployment with a JSON error body naming unknown-deployment (F-11 AC-9, R7)', async () => {
    const answer = await sendToMock(mock.url, DEPLOYMENT_PATH('unknown-deployment'));
    expect(answer.contentType).toMatch(/^application\/json/);
    expect(errorMessage(answer)).toContain('unknown-deployment');
  });

  it('answers the lookup of mock-deployment from resource group other with an error naming mock-deployment and other (F-11 AC-10, R7)', async () => {
    const message = errorMessage(await sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), { resourceGroup: 'other' }));
    expect([message.includes('mock-deployment'), message.includes('other')]).toEqual([true, true]);
  });

  it('answers the lookup of resource group default with 200 (F-11 AC-10)', async () => {
    expect((await sendToMock(mock.url, RESOURCE_GROUP_PATH('default'))).status).toBe(200);
  });

  it('answers the lookup of resource group other with an error naming other (F-11 AC-10, R7)', async () => {
    expect(errorMessage(await sendToMock(mock.url, RESOURCE_GROUP_PATH('other')))).toContain('other');
  });

  it('answers the deployment lookup without AI-Resource-Group with an error naming the missing resource group (F-11 AC-11, R7)', async () => {
    const answer = await sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), { resourceGroup: null });
    expect(errorMessage(answer)).toMatch(/resource group/i);
  });

  it('lists mock-model and not other-model in the model list of resource group default (F-11 AC-12)', async () => {
    const models = modelsOf(await sendToMock(mock.url, MODELS_PATH));
    expect([models.includes('mock-model'), models.includes('other-model')]).toEqual([true, false]);
  });

  it('answers the model list without AI-Resource-Group with 400 (F-11 AC-11)', async () => {
    expect((await sendToMock(mock.url, MODELS_PATH, { resourceGroup: null })).status).toBe(400);
  });

  it('answers a POST on a lookup path with 405 and Allow: GET (F-11 AC-29)', async () => {
    const answer = await sendToMock(mock.url, DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), { method: 'POST', body: '{}' });
    expect([answer.status, answer.headers.get('allow')]).toEqual([405, 'GET']);
  });

  it('records each lookup with its path and status, and not as a completion answer (F-11 AC-9)', async () => {
    const answersBefore = mock.answers.length;
    await sendToMock(mock.url, DEPLOYMENT_PATH('recorded-deployment'));
    expect(lookupsOf(mock)).toContainEqual({ path: DEPLOYMENT_PATH('recorded-deployment'), status: 404 });
    expect(mock.answers.length).toBe(answersBefore);
  });
});

describe('mock model service: checks of every completion request (F-11 AC-9 to AC-12)', () => {
  it('refuses a storyline completion without AI-Resource-Group with an error naming the missing resource group and no completion (F-11 AC-11, R7)', async () => {
    const answer = await sendCompletion(mock.url, 'ACCRUALS/2/1', { resourceGroup: null });
    expect(errorMessage(answer)).toMatch(/resource group/i);
    expect(asAnswer(answer.body).final_result).toBeUndefined();
  });

  it('refuses a completion for unknown-deployment with an error naming it and no completion (F-11 AC-9, R7)', async () => {
    const answer = await sendCompletion(mock.url, 'ACCRUALS/2/1', { deploymentId: 'unknown-deployment' });
    expect(errorMessage(answer)).toContain('unknown-deployment');
    expect(asAnswer(answer.body).final_result).toBeUndefined();
  });

  it('refuses a completion for mock-deployment from resource group other with no completion (F-11 AC-10, R7)', async () => {
    const answer = await sendCompletion(mock.url, 'ACCRUALS/2/1', { resourceGroup: 'other' });
    expect([answer.status, asAnswer(answer.body).final_result]).toEqual([404, undefined]);
  });

  it('refuses a completion for model other-model with location LLM Module and a message naming other-model (F-11 AC-12, R7)', async () => {
    const answer = await sendCompletion(mock.url, 'ACCRUALS/2/1', { modelName: 'other-model' });
    expect([asAnswer(answer.body).error?.location, errorMessage(answer).includes('other-model')]).toEqual(['LLM Module', true]);
  });

  it('answers the storyline completion of mock-deployment, resource group default and model mock-model with 200 (F-11 AC-29)', async () => {
    const answer = await sendCompletion(mock.url, 'ACCRUALS/2/1');
    expect([answer.status, asAnswer(answer.body).final_result?.model]).toEqual([200, 'mock-model']);
  });
});

describe('mock model service: no page, no console, no screen (F-11 AC-23, intent 11)', () => {
  const PATHS = ['/', completionPath(), DEPLOYMENT_PATH(MOCK_CONFIG.deploymentId), '/console', '/index.html'];

  it.each(PATHS)('answers GET %s with Accept text/html as JSON, never HTML (F-11 AC-23, intent 11)', async (path) => {
    const answer = await sendToMock(mock.url, path, { accept: 'text/html', resourceGroup: null });
    expect(answer.contentType).toMatch(/^application\/json/);
    expect(answer.text).not.toMatch(/<html|<!doctype/i);
  });

  it.each(PATHS)('answers GET %s with Accept text/html with a JSON error body (F-11 AC-23, intent 11)', async (path) => {
    const answer = await sendToMock(mock.url, path, { accept: 'text/html', resourceGroup: null });
    expect((answer.body as { error?: unknown } | undefined)?.error).toBeDefined();
  });
});
