import cds from '@sap/cds';
import { ACCRUALS_USER, startTestRun } from './helpers/agent-run';
import { ROOT } from './helpers/model';
import { httpStatus } from './helpers/odata';
import type { Row } from './helpers/seed';
import { readRows } from './helpers/seed';

const { PATCH, DELETE } = cds.test(ROOT);
const controller = { auth: { username: 'controller', password: '' } };

/** A TOOL_CALL trace event of a finished storyline run, read from the database. */
async function toolCallEvent(): Promise<Row> {
  const row = (await readRows('closeworkspace.TraceEvents', { actionName: 'TOOL_CALL', actor: ACCRUALS_USER }))[0];
  if (!row) {
    throw new Error('No TOOL_CALL trace event');
  }
  return row;
}

async function storedEvent(id: unknown): Promise<Row | undefined> {
  return (await readRows('closeworkspace.TraceEvents', { ID: id }))[0];
}

describe.each([
  ['WorkspaceService', '/odata/v4/workspace'],
  ['GovernanceService', '/odata/v4/governance'],
])('%s: trace integrity of TOOL_CALL events (architecture 10)', (_service, root) => {
  let event: Row;

  beforeAll(async () => {
    await startTestRun();
    event = await toolCallEvent();
  });

  it('answers PATCH on a TOOL_CALL event with 4xx and leaves the event unchanged (F-05 AC-38)', async () => {
    const status = await httpStatus(PATCH(`${root}/TraceEvents(${String(event.ID)})`, { outcome: 'FAILED', text: 'Changed' }, controller));
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(await storedEvent(event.ID)).toEqual(event);
  });

  it('answers DELETE on a TOOL_CALL event with 4xx and keeps the event (F-05 AC-38)', async () => {
    const status = await httpStatus(DELETE(`${root}/TraceEvents(${String(event.ID)})`, controller));
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(await storedEvent(event.ID)).toEqual(event);
  });
});
