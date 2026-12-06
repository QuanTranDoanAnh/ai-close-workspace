import cds from '@sap/cds';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import { accrualsAgent } from '../../srv/agents/accruals/accruals.agent';
import { closingAdvisorAgent } from '../../srv/agents/closing-advisor/closing-advisor.agent';
import {
  ACCRUALS_USER,
  STORYLINE_DOCUMENTS,
  captureLog,
  documentsOfRun,
  hashOf,
  journalOfRun,
  runRow,
  startTestRun,
  stepStatuses,
  usageOf,
} from '../helpers/agent-run';
import { proposalsOf, runFigures, setSetting } from '../helpers/close-run';
import type { HubStandIn } from '../helpers/hub-stand-in';
import {
  AC7_TOKENS,
  HUB_CONFIG,
  configureHub,
  modulesOf,
  repliesFromStored,
  startHubStandIn,
  stringsOf,
  toolNamesOf,
} from '../helpers/hub-stand-in';
import { ROOT } from '../helpers/model';
import type { RecordingModel } from '../helpers/scripted-model';
import { throwingModel } from '../helpers/scripted-model';
import { cents } from '../helpers/seed';
import { seedRows } from '../fixtures/seed-files';

const test = cds.test(ROOT);

/** A run with SCRIPTED = false: the live adapter on a stand-in hub that answers with the stored responses (F-10 AC-5). */
describe('live run: steps 1 and 2 through the live adapter on a stand-in hub (AD-15; scenes 1 and 2)', () => {
  let hub: HubStandIn;
  let replay: RecordingModel;
  let runId: string;
  let logLines: string[];
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = configureHub();
    hub = await startHubStandIn({ replies: repliesFromStored(), tokens: AC7_TOKENS });
    replay = throwingModel();
    const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
    logLines = captureLog('model');
    ({ runId } = await startTestRun({ start: { modelAdapters: { replay, live: () => live } } }));
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await hub.close();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('ends step 1 DONE, step 2 NEEDS_DECISION and leaves steps 3, 4 and 5 NOT_STARTED (F-10 AC-5)', async () => {
    expect(await stepStatuses(runId)).toEqual(['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED']);
  });

  it('posts documents 0100000001 to 0100000007, all by AGENT_ACCR_01 (F-10 AC-5, R1, R9)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
    expect([...new Set((await journalOfRun(runId)).map((line) => line.postedBy))]).toEqual([ACCRUALS_USER]);
  });

  it('holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly (F-10 AC-5, R1, R13)', async () => {
    const proposals = await proposalsOf(runId);
    expect(proposals).toHaveLength(1);
    expect(cents(proposals[0]?.amount)).toBe(4820000);
    expect(proposals[0]).toMatchObject({ status: 'PENDING', reasonCode: 'OVER_LIMIT' });
    expect(Boolean(proposals[0]?.isAnomaly)).toBe(true);
  });

  it('counts postingsAuto 7 and blockersNow 6 and leaves the run WAITING_FOR_DECISION (F-10 AC-5, R13)', async () => {
    const figures = await runFigures(runId);
    expect([figures.postingsAuto, Number(figures.blockersNow), (await runRow(runId)).status]).toEqual([7, 6, 'WAITING_FOR_DECISION']);
  });

  it('reaches the hub and never calls the replay adapter (F-10 AC-5)', () => {
    expect(hub.requests.length).toBeGreaterThan(0);
    expect(replay.calls).toHaveLength(0);
  });

  it('sends every request to the completion endpoint of the configured deployment (F-10 AC-6)', () => {
    for (const request of hub.requests) {
      expect(request.path).toContain(`/inference/deployments/${HUB_CONFIG.deploymentId}/`);
    }
  });

  it('names the configured model with temperature 0 in every request (F-10 AC-6)', () => {
    for (const request of hub.requests) {
      const model = modulesOf(request.body).prompt_templating?.model;
      expect([model?.name, model?.params?.temperature]).toEqual([HUB_CONFIG.modelName, 0]);
    }
  });

  it('switches input and output filtering on in every request (F-10 AC-6, R8)', () => {
    for (const request of hub.requests) {
      const filtering = modulesOf(request.body).filtering;
      expect(filtering?.input?.filters?.length ?? 0).toBeGreaterThan(0);
      expect(filtering?.output?.filters?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it('offers the accruals agent exactly listUninvoicedReceipts, buildAccrualEntry and requestPosting (F-10 AC-6)', () => {
    const accruals = hub.requestsOf('ACCRUALS');
    expect(accruals.length).toBeGreaterThan(0);
    for (const request of accruals) {
      expect(toolNamesOf(request.body)).toEqual(accrualsAgent.tools.map((tool) => tool.name));
    }
  });

  it('offers the closing advisor exactly listClosingTasks (F-10 AC-6)', () => {
    const advisor = hub.requestsOf('CLOSING_ADVISOR');
    expect(advisor.length).toBeGreaterThan(0);
    for (const request of advisor) {
      expect(toolNamesOf(request.body)).toEqual(closingAdvisorAgent.tools.map((tool) => tool.name));
    }
  });

  it('sends no placeholder values in any request (F-10 AC-6, R4)', () => {
    for (const request of hub.requests) {
      expect(Object.keys(request.body.placeholder_values ?? {})).toEqual([]);
    }
  });

  it('counts per consumer one call per reply with 1,200 input and 85 output tokens each (F-10 AC-7)', async () => {
    const usage = (await usageOf(runId))
      .map((row) => ({
        consumer: row.consumer,
        calls: Number(row.calls),
        inputTokens: Number(row.inputTokens),
        outputTokens: Number(row.outputTokens),
      }))
      .sort((a, b) => String(a.consumer).localeCompare(String(b.consumer)));
    const expected = ['ACCRUALS', 'CLOSING_ADVISOR'].map((consumer) => {
      const calls = hub.requestsOf(consumer as 'ACCRUALS' | 'CLOSING_ADVISOR').length;
      return { consumer, calls, inputTokens: calls * 1200, outputTokens: calls * 85 };
    });
    expect(usage).toEqual(expected);
  });

  it('counts 4 ACCRUALS calls with 4,800 input and 340 output tokens for the four stored accruals replies (F-10 AC-7)', async () => {
    const accruals = (await usageOf(runId)).find((row) => row.consumer === 'ACCRUALS');
    expect([Number(accruals?.calls), Number(accruals?.inputTokens), Number(accruals?.outputTokens)]).toEqual([4, 4800, 340]);
  });

  it('sends no permission snapshot and no part of it to the hub (F-10 AC-14, R8)', async () => {
    const snapshot = String((await runRow(runId)).authSnapshot);
    for (const request of hub.requests) {
      expect(request.raw).not.toContain(snapshot);
      expect(stringsOf(request.body)).not.toMatch(/companyCodes|authSnapshot/);
    }
  });

  it('sends no e-mail address to the hub (F-10 AC-14, R8)', () => {
    for (const request of hub.requests) {
      expect(stringsOf(request.body)).not.toMatch(/\S+@\S+/);
    }
  });

  it('sends no run ID, idempotency key or other UUID to the hub (F-10 AC-14, R8)', () => {
    for (const request of hub.requests) {
      expect(request.raw).not.toContain(runId);
      expect(request.raw).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    }
  });

  it('sends no time stamp of 2026-10-31 to the hub (F-10 AC-14, R8)', () => {
    for (const request of hub.requests) {
      expect(stringsOf(request.body)).not.toContain('2026-10-31T');
    }
  });

  it('sends no person name other than the demo owner names of the seed and no technical user (F-10 AC-14, R8)', () => {
    const owners = new Set(seedRows('sim-ClosingTasks.csv').map((row) => row.owner));
    const sentOwners = hub.requests.flatMap((request) =>
      [...stringsOf(request.body).matchAll(/"owner"\s*:\s*"([^"]*)"/g)].map((match) => match[1] ?? ''),
    );
    expect(sentOwners.length).toBeGreaterThan(0);
    expect(sentOwners.filter((owner) => !owners.has(owner))).toEqual([]);
    for (const request of hub.requests) {
      expect(stringsOf(request.body)).not.toMatch(/AGENT_[A-Z]+_\d+|\bcontroller\b/);
    }
  });

  it('writes one model log entry with a prompt hash per live call (F-10 AC-24)', () => {
    expect(logLines.filter((line) => hashOf(line) !== undefined)).toHaveLength(hub.requests.length);
  });

  it('names consumer, step and call number in each model log entry (F-10 AC-24)', () => {
    const logged = logLines.filter((line) => hashOf(line) !== undefined);
    for (const request of hub.requests) {
      const step = request.consumer === 'CLOSING_ADVISOR' ? 1 : 2;
      const match = logged.filter(
        (line) =>
          line.includes(request.consumer) &&
          new RegExp(`\\bstep ${step}\\b`).test(line) &&
          new RegExp(`\\bcall ${request.callNo}\\b`).test(line),
      );
      expect(match).toHaveLength(1);
    }
  });

  it('writes no task text, tool schema, credential or token to the model log (F-10 AC-24)', () => {
    const tasks = [accrualsAgent.task, closingAdvisorAgent.task].map((task) => task.slice(0, 40));
    for (const line of logLines) {
      for (const task of tasks) {
        expect(line).not.toContain(task);
      }
      expect(line).not.toMatch(/"properties"|additionalProperties|Bearer|authorization|client.?secret|access_token/i);
      expect(line).not.toContain('Demo Supplier');
    }
  });
});
