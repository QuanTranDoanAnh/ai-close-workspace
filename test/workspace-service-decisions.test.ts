import cds from '@sap/cds';
import type { RequestOutcome } from '../srv/orchestrator/posting-requests';
import { requestPosting } from '../srv/orchestrator/posting-requests';
import { NOW, accrualRequest, createRun, expectReasonsNameRules, proposal, recordedProposals, traceEvents } from './helpers/close-run';
import { ROOT } from './helpers/model';
import { httpStatus } from './helpers/odata';
import { readRows } from './helpers/seed';

const test = cds.test(ROOT);
const { POST, PATCH, DELETE } = test;

const controller = { auth: { username: 'controller', password: '' } };
const viewer = { auth: { username: 'viewer', password: '' } };
const alice = { auth: { username: 'alice', password: '' } };

/** A seeded trace event of the August run. */
const SEEDED_EVENT = '000000b3-0000-4000-8000-000000000011';

function heldId(outcome: RequestOutcome): string {
  if (outcome.kind !== 'HELD') {
    throw new Error(`Expected HELD, got ${outcome.kind}`);
  }
  return outcome.proposalId;
}

describe('WorkspaceService decision actions (R3; open question 1)', () => {
  let runId: string;
  let pendingId: string;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    pendingId = heldId(await requestPosting(accrualRequest(runId, 'TEST-HTTP-1', '30000.00'), NOW));
  });

  it('answers approve without credentials with 401 and keeps the proposal PENDING (F-04 AC-19, R3)', async () => {
    expect(await httpStatus(POST('/odata/v4/workspace/approve', { proposalID: pendingId }))).toBe(401);
    expect((await proposal(pendingId)).status).toBe('PENDING');
  });

  it.each(['approve', 'reject', 'reverse', 'reopen'])(
    'answers %s by a user with role Viewer only with 403 and keeps the proposal PENDING (F-04 AC-19, R3)',
    async (action) => {
      expect(await httpStatus(POST(`/odata/v4/workspace/${action}`, { proposalID: pendingId }, viewer))).toBe(403);
      expect((await proposal(pendingId)).status).toBe('PENDING');
    },
  );

  it('writes no trace event for a refused call (F-04 AC-19, R3)', async () => {
    const actions = (await traceEvents(runId)).map((event) => event.actionName);
    expect(actions).toEqual(['APPROVAL_REQUESTED']);
  });

  it('answers approve by the demo controller with 200 and status POSTED (F-04 AC-19, AC-20, R3)', async () => {
    const response = await POST('/odata/v4/workspace/approve', { proposalID: pendingId }, controller);
    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({ status: 'POSTED', decidedBy: 'controller' });
  });

  it('records the controller as decider and AGENT_ACCR_01 as poster after the HTTP approval (F-04 AC-20, R3)', async () => {
    const stored = await proposal(pendingId);
    const lines = await readRows('sim.JournalEntries', { documentNumber: stored.documentNumber });
    expect(stored.decidedBy).toBe('controller');
    expect(lines.map((line) => line.postedBy)).toEqual(['AGENT_ACCR_01', 'AGENT_ACCR_01']);
  });

  it('answers approve on an unknown proposal ID with 404 (F-04 AC-25)', async () => {
    expect(await httpStatus(POST('/odata/v4/workspace/approve', { proposalID: '00000000-0000-4000-8000-0000000000ff' }, controller))).toBe(
      404,
    );
  });

  it('carries a reason code and a reason text naming R1, R2 or R10 on every proposal (F-04 AC-34, R5)', async () => {
    expectReasonsNameRules(await recordedProposals());
  });
});

describe('trace integrity over HTTP (architecture 10)', () => {
  it.each([
    ['PATCH', 'workspace'],
    ['DELETE', 'workspace'],
    ['PATCH', 'governance'],
    ['DELETE', 'governance'],
  ])('answers %s on TraceEvents of the %s service with 4xx and leaves the event unchanged (F-04 AC-33)', async (method, service) => {
    const before = await readRows('closeworkspace.TraceEvents', { ID: SEEDED_EVENT });
    expect(before).toHaveLength(1);
    const url = `/odata/v4/${service}/TraceEvents(${SEEDED_EVENT})`;
    const status = await httpStatus(method === 'PATCH' ? PATCH(url, { text: 'changed' }, alice) : DELETE(url, alice));
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(await readRows('closeworkspace.TraceEvents', { ID: SEEDED_EVENT })).toEqual(before);
  });
});
