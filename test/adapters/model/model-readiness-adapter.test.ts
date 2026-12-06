import type { MockModel } from '../../../mock-model/server';
import { checkModelReadiness } from '../../../srv/adapters/model/model-readiness.adapter';
import type { StandIn } from '../../helpers/http-stand-in';
import { answerJson, startStandIn, unusedLocalUrl } from '../../helpers/http-stand-in';
import { MOCK_CONFIG, startMock } from '../../helpers/mock-model';

/**
 * F-11 tests of the readiness check of a live run (Q9; plan, readiness check): before a run is created it asks the
 * configured model service whether the deployment exists in the resource group and serves the model, and maps each
 * refusal to a status and a text key. It sends no completion request and counts nothing (R13).
 */

let mock: MockModel;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});

afterAll(async () => {
  await mock.close();
});

/** A target of the readiness check: the model access of the common preconditions with parts replaced. */
function targetOn(
  url: string,
  parts: { deploymentId?: string; resourceGroup?: string; modelName?: string } = {},
): { config: { deploymentId: string; resourceGroup: string; modelName: string }; destination: { url: string } } {
  return { config: { ...MOCK_CONFIG, ...parts }, destination: { url } };
}

describe('checkModelReadiness against the mock model service (F-11 AC-9 to AC-12)', () => {
  it('reports ready for deployment mock-deployment, resource group default and model mock-model (F-11 AC-9)', async () => {
    expect(await checkModelReadiness(targetOn(mock.url))).toEqual({ ok: true });
  });

  it('refuses deployment unknown-deployment with 400 and model.deploymentNotFound naming it (F-11 AC-9, R7)', async () => {
    expect(await checkModelReadiness(targetOn(mock.url, { deploymentId: 'unknown-deployment' }))).toEqual({
      ok: false,
      status: 400,
      text: { key: 'model.deploymentNotFound', args: ['unknown-deployment'] },
    });
  });

  it('refuses resource group other with 400 and model.resourceGroupNotAllowed naming deployment and group (F-11 AC-10, R7)', async () => {
    expect(await checkModelReadiness(targetOn(mock.url, { resourceGroup: 'other' }))).toEqual({
      ok: false,
      status: 400,
      text: { key: 'model.resourceGroupNotAllowed', args: ['mock-deployment', 'other'] },
    });
  });

  it('refuses model other-model with 400 and model.modelNotAvailable naming model and deployment (F-11 AC-12, R7)', async () => {
    expect(await checkModelReadiness(targetOn(mock.url, { modelName: 'other-model' }))).toEqual({
      ok: false,
      status: 400,
      text: { key: 'model.modelNotAvailable', args: ['other-model', 'mock-deployment'] },
    });
  });

  it('sends no completion request to the mock in any of these checks (F-11 AC-9, R13)', () => {
    expect(mock.answers).toEqual([]);
  });
});

describe('checkModelReadiness when the model service does not answer as expected (F-11 AC-27)', () => {
  it('refuses with 503 and model.serviceUnreachableAtStart when nothing listens at the address (F-11 AC-27, R7)', async () => {
    expect(await checkModelReadiness(targetOn(await unusedLocalUrl()))).toEqual({
      ok: false,
      status: 503,
      text: { key: 'model.serviceUnreachableAtStart', args: [] },
    });
  });

  it('answers within 15 seconds when nothing listens at the address (F-11 AC-27)', async () => {
    const began = Date.now();
    await checkModelReadiness(targetOn(await unusedLocalUrl()));
    expect(Date.now() - began).toBeLessThan(15000);
  });

  it('refuses with 503 and model.startCheckFailed naming 500 when the deployment lookup answers 500 (F-11 AC-27, R7)', async () => {
    const standIn: StandIn = await startStandIn(answerJson(500, { error: { code: 'INTERNAL', message: 'Internal server error.' } }));
    try {
      expect(await checkModelReadiness(targetOn(standIn.url))).toEqual({
        ok: false,
        status: 503,
        text: { key: 'model.startCheckFailed', args: ['500'] },
      });
    } finally {
      await standIn.close();
    }
  });
});
