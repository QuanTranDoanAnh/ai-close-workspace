import cds from '@sap/cds';
import { startRun } from '../srv/orchestrator/run-start';
import { startInput } from './helpers/agent-run';
import { NOW } from './helpers/close-run';
import { ROOT } from './helpers/model';
import { httpStatus, valueOf } from './helpers/odata';
import { readRows } from './helpers/seed';
import type { StatusMappingRow } from './helpers/status-vocabulary';
import { ENTITY_OF_KIND, STATUS_MAPPING, stateToCriticality } from './helpers/status-vocabulary';

const test = cds.test(ROOT);
const { GET, PATCH, DELETE } = test;
const controller = { auth: { username: 'controller', password: '' } };

const SERVICE = '/odata/v4/workspace';
const SEPTEMBER_RUN = '000000b0-0000-4000-8000-000000000002';
const AUGUST_RUN = '000000b0-0000-4000-8000-000000000001';
const UNKNOWN_RUN = '000000b0-0000-4000-8000-000000000099';
const SEPTEMBER_TITLE = 'Close September 2026 for company code 1010';
const AUGUST_TITLE = 'Close August 2026 for company code 1010';

interface RunRead {
  ID: string;
  title: string;
  companyCode: string;
  fiscalPeriod: string;
  mode: string;
  status: string;
  statusCriticality?: number | null;
  changeCounter?: number;
  messages?: { seqNo: number; role: string; text: string }[];
}

/** Inserts one row of the kind with the given status into the database and returns its ID. */
async function insertWithStatus(row: StatusMappingRow): Promise<string> {
  const ID = cds.utils.uuid();
  const entity = `closeworkspace.${ENTITY_OF_KIND[row.kind]}`;
  const entry =
    row.kind === 'RUN'
      ? {
          ID,
          title: 'Criticality probe',
          scenario: 'CLOSE_STATUS',
          companyCode: '1010',
          fiscalPeriod: '10/2026',
          mode: 'SIMULATED',
          status: row.code,
        }
      : { ID, status: row.code };
  await cds.run(cds.ql.INSERT.into(entity).entries(entry));
  return ID;
}

async function storedRun(id: string): Promise<Record<string, unknown> | undefined> {
  return (await readRows('closeworkspace.Runs', { ID: id }))[0];
}

async function storedMode(): Promise<unknown> {
  return (await readRows('closeworkspace.Settings', { code: 'MODE' }))[0]?.value;
}

describe('WorkspaceService frame: status criticality (decision 2)', () => {
  const inserted: { entity: string; ID: string }[] = [];

  beforeAll(async () => {
    await test.data.reset();
  });

  afterEach(async () => {
    for (const row of inserted.splice(0)) {
      await cds.run(cds.ql.DELETE.from(row.entity).where({ ID: row.ID }));
    }
  });

  it.each(STATUS_MAPPING.map((row) => [row.kind, row.code, stateToCriticality(row.entry.state), row] as const))(
    'delivers for %s %s the criticality %i of the formatter state (F-06 AC-30)',
    async (kind, _code, criticality, row) => {
      const ID = await insertWithStatus(row);
      inserted.push({ entity: `closeworkspace.${ENTITY_OF_KIND[kind]}`, ID });
      const response = await GET(`${SERVICE}/${ENTITY_OF_KIND[kind]}(${ID})?$select=status,statusCriticality`, controller);
      expect((response.data as { statusCriticality?: unknown }).statusCriticality).toBe(criticality);
    },
  );

  it('returns the September run as COMPLETED with criticality 3, Positive (F-06 AC-30)', async () => {
    const response = await GET(`${SERVICE}/Runs(${SEPTEMBER_RUN})?$select=status,statusCriticality`, controller);
    expect(response.data).toMatchObject({ status: 'COMPLETED', statusCriticality: 3 });
  });

  it.each(Object.values(ENTITY_OF_KIND))('marks statusCriticality of %s as Core.Computed in $metadata (F-06 AC-30)', async (entity) => {
    const response = await GET(`${SERVICE}/$metadata`, controller);
    const pattern = new RegExp(
      `<Annotations Target="WorkspaceService\\.${entity}/statusCriticality">[\\s\\S]*?Core\\.Computed[\\s\\S]*?</Annotations>`,
    );
    expect(String(response.data)).toMatch(pattern);
  });

  it('answers PATCH of statusCriticality with 4xx and keeps the criticality 3 (F-06 AC-30)', async () => {
    const before = await storedRun(SEPTEMBER_RUN);
    const status = await httpStatus(PATCH(`${SERVICE}/Runs(${SEPTEMBER_RUN})`, { statusCriticality: 1 }, controller));
    const after = await GET(`${SERVICE}/Runs(${SEPTEMBER_RUN})?$select=statusCriticality`, controller);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(await storedRun(SEPTEMBER_RUN)).toEqual(before);
    expect((after.data as { statusCriticality?: unknown }).statusCriticality).toBe(3);
  });
});

describe('WorkspaceService frame: setting MODE (decision 6)', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  it('returns MODE with value SIMULATED (F-06 AC-31)', async () => {
    const response = await GET(`${SERVICE}/Settings('MODE')`, controller);
    expect(response.data).toMatchObject({ code: 'MODE', value: 'SIMULATED' });
  });

  it('answers PATCH on MODE with a 4xx other than 404 and keeps the value (F-06 AC-31)', async () => {
    const status = await httpStatus(PATCH(`${SERVICE}/Settings('MODE')`, { value: 'LIVE' }, controller));
    // 404 would mean the entity set is missing; the read-only projection must answer with another 4xx
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(status).not.toBe(404);
    expect(await storedMode()).toBe('SIMULATED');
  });

  it('answers DELETE on MODE with a 4xx other than 404 and keeps the value (F-06 AC-31)', async () => {
    const status = await httpStatus(DELETE(`${SERVICE}/Settings('MODE')`, controller));
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(status).not.toBe(404);
    expect(await storedMode()).toBe('SIMULATED');
  });

  it('answers AUTO_POST_LIMIT with 404 while MODE is readable (F-06 AC-31)', async () => {
    const mode = await httpStatus(GET(`${SERVICE}/Settings('MODE')`, controller));
    const limit = await httpStatus(GET(`${SERVICE}/Settings('AUTO_POST_LIMIT')`, controller));
    expect([mode, limit]).toEqual([200, 404]);
  });

  it('lists exactly MODE and the two defaults, DEFAULT_COMPANY_CODE and DEFAULT_FISCAL_PERIOD (F-06 AC-31, INT-01 Q1)', async () => {
    const response = await GET(`${SERVICE}/Settings`, controller);
    expect(
      valueOf<{ code: string }>(response.data)
        .map((row) => row.code)
        .sort(),
    ).toEqual(['DEFAULT_COMPANY_CODE', 'DEFAULT_FISCAL_PERIOD', 'MODE']);
  });

  it('returns the default company code 1010 and the default period 10/2026 (INT-01 AC-23, Q1)', async () => {
    const code = await GET(`${SERVICE}/Settings('DEFAULT_COMPANY_CODE')`, controller);
    const period = await GET(`${SERVICE}/Settings('DEFAULT_FISCAL_PERIOD')`, controller);
    expect([code.data, period.data]).toMatchObject([{ value: '1010' }, { value: '10/2026' }]);
  });

  it('answers PATCH on DEFAULT_COMPANY_CODE with a 4xx other than 404 and keeps the value (INT-01 Q1, F-06 AC-31)', async () => {
    const status = await httpStatus(PATCH(`${SERVICE}/Settings('DEFAULT_COMPANY_CODE')`, { value: '1710' }, controller));
    const stored = (await cds.run(cds.ql.SELECT.one.from('closeworkspace.Settings').where({ code: 'DEFAULT_COMPANY_CODE' }))) as
      { value?: unknown } | undefined;
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(status).not.toBe(404);
    expect(stored?.value).toBe('1010');
  });
});

describe('WorkspaceService frame: History, header and thread on the seed', () => {
  beforeAll(async () => {
    await test.data.reset();
  });

  it('lists the September run above the August run, newest first (F-06 AC-14)', async () => {
    const response = await GET(`${SERVICE}/Runs?$select=ID,title,status&$orderby=createdAt desc`, controller);
    expect(valueOf<RunRead>(response.data).map((run) => run.title)).toEqual([SEPTEMBER_TITLE, AUGUST_TITLE]);
  });

  it('gives both seeded runs status COMPLETED with criticality 3, Positive (F-06 AC-14)', async () => {
    const response = await GET(`${SERVICE}/Runs?$select=ID,status,statusCriticality&$orderby=createdAt desc`, controller);
    expect(valueOf<RunRead>(response.data).map((run) => [run.status, run.statusCriticality])).toEqual([
      ['COMPLETED', 3],
      ['COMPLETED', 3],
    ]);
  });

  it('returns the September header: title, 1010, 09/2026, SIMULATED, COMPLETED (F-06 AC-15)', async () => {
    const response = await GET(`${SERVICE}/Runs(${SEPTEMBER_RUN})?$select=title,companyCode,fiscalPeriod,mode,status`, controller);
    expect(response.data).toMatchObject({
      title: SEPTEMBER_TITLE,
      companyCode: '1010',
      fiscalPeriod: '09/2026',
      mode: 'SIMULATED',
      status: 'COMPLETED',
    });
  });

  it('returns the three September messages in order with roles USER, ASSISTANT, ASSISTANT (F-06 AC-15, AC-17)', async () => {
    const response = await GET(
      `${SERVICE}/Runs(${SEPTEMBER_RUN})?$select=ID&$expand=messages($orderby=seqNo;$select=seqNo,role,text)`,
      controller,
    );
    const messages = (response.data as RunRead).messages ?? [];
    expect(messages.map((message) => [message.role, message.text])).toEqual([
      ['USER', 'Close September for company code 1010 and show me what is blocking'],
      ['ASSISTANT', 'I have planned the September close for company code 1010 in five steps and started the agents.'],
      ['ASSISTANT', 'The September close for company code 1010 is ready. All plan steps are done.'],
    ]);
  });

  it('returns the August header with period 08/2026 (F-06 AC-16)', async () => {
    const response = await GET(`${SERVICE}/Runs(${AUGUST_RUN})?$select=title,fiscalPeriod`, controller);
    expect(response.data).toMatchObject({ title: AUGUST_TITLE, fiscalPeriod: '08/2026' });
  });

  it('returns the first August message (F-06 AC-16)', async () => {
    const response = await GET(`${SERVICE}/Runs(${AUGUST_RUN})?$select=ID&$expand=messages($orderby=seqNo;$select=seqNo,text)`, controller);
    expect((response.data as RunRead).messages?.[0]?.text).toBe('Close August for company code 1010 and show me what is blocking');
  });

  it('answers an unknown run ID with 404 (F-06 AC-19)', async () => {
    expect(await httpStatus(GET(`${SERVICE}/Runs(${UNKNOWN_RUN})`, controller))).toBe(404);
  });
});

describe('WorkspaceService frame: a storyline run in the background (AD-06)', () => {
  let runId: string;
  let counterAtStart: number;

  beforeAll(async () => {
    await test.data.reset();
    const started = await startRun(startInput(), { now: () => NOW });
    runId = started.runId;
    counterAtStart = Number((await storedRun(runId))?.changeCounter ?? 0);
    await started.settled;
  });

  it('lists the new run first, above the September run (F-06 AC-23)', async () => {
    const response = await GET(`${SERVICE}/Runs?$select=ID&$orderby=createdAt desc`, controller);
    expect(valueOf<RunRead>(response.data).map((run) => run.ID)).toEqual([runId, SEPTEMBER_RUN, AUGUST_RUN]);
  });

  it('raises the changeCounter of the run while its agents work (F-06 AC-22)', async () => {
    const response = await GET(`${SERVICE}/Runs(${runId})?$select=changeCounter`, controller);
    expect((response.data as RunRead).changeCounter).toBeGreaterThan(counterAtStart);
  });

  it('gives the run at WAITING_FOR_DECISION the criticality 2, Critical (F-06 AC-22)', async () => {
    const response = await GET(`${SERVICE}/Runs(${runId})?$select=status,statusCriticality`, controller);
    expect(response.data).toMatchObject({ status: 'WAITING_FOR_DECISION', statusCriticality: 2 });
  });
});
