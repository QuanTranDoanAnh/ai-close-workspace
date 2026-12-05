import path from 'node:path';
import cds from '@sap/cds';
import { entitySets, httpStatus, valueOf } from './helpers/odata';
import { periodNumber } from './helpers/seed';

const { GET, POST } = cds.test(path.join(__dirname, '..'));
const alice = { auth: { username: 'alice', password: '' } };

describe('WorkspaceService', () => {
  it('serves the index page (F-01 AC-5)', async () => {
    const response = await GET('/', alice);
    expect(response.status).toBe(200);
  });

  it('serves the service root (F-01 AC-5)', async () => {
    const response = await GET('/odata/v4/workspace', alice);
    expect(response.status).toBe(200);
  });

  it('runs on in-memory SQLite (F-01 AC-5)', () => {
    const db = cds.env.requires.db as { kind?: string; credentials?: { url?: string } };
    expect(db.kind).toBe('sqlite');
    expect(db.credentials?.url).toBe(':memory:');
  });
});

interface SeededRun {
  status: string;
  companyCode: string;
  mode: string;
  scenario: string;
  fiscalPeriod: string;
  goalText: string | null;
  startedBy: string;
  messages: { role: string }[];
  steps: { status: string }[];
  events: unknown[];
}

describe('WorkspaceService projections and seed (F-02)', () => {
  let runs: SeededRun[];

  beforeAll(async () => {
    const response = await GET('/odata/v4/workspace/Runs?$orderby=modifiedAt desc&$expand=messages,steps,events', alice);
    runs = valueOf<SeededRun>(response.data);
  });

  it('answers GET Runs with 200 (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/workspace/Runs', alice);
    expect(response.status).toBe(200);
  });

  it('rejects POST on the read-only Proposals with a 4xx status (F-02 AC-9)', async () => {
    const read = await GET('/odata/v4/workspace/Proposals', alice);
    const status = await httpStatus(POST('/odata/v4/workspace/Proposals', { title: 'Demo' }, alice));
    // the entity set exists (GET 200), so a 4xx other than 404 comes from the read-only projection
    expect(read.status).toBe(200);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(status).not.toBe(404);
  });

  it('lists exactly the entity sets of the contract in $metadata (F-02 AC-9, F-06 AC-31)', async () => {
    const response = await GET('/odata/v4/workspace/$metadata', alice);
    expect(entitySets(response.data)).toEqual(
      [
        'Runs',
        'Messages',
        'PlanSteps',
        'AgentActions',
        'Proposals',
        'ProposalLines',
        'EvidenceItems',
        'Handoffs',
        'ScheduledChecks',
        'Signals',
        'TraceEvents',
        'MappingEntries',
        'Settings',
      ].sort(),
    );
  });

  it('seeds exactly two history runs (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
  });

  it('seeds the history runs as completed simulated close-status runs of company code 1010 (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run).toMatchObject({ status: 'COMPLETED', companyCode: '1010', mode: 'SIMULATED', scenario: 'CLOSE_STATUS' });
    }
  });

  it('seeds the history runs in two different periods before 10/2026 (F-02 AC-20)', () => {
    const periods = runs.map((run) => run.fiscalPeriod);
    expect(new Set(periods).size).toBe(2);
    for (const value of periods) {
      expect(periodNumber(value)).toBeLessThan(periodNumber('10/2026'));
    }
  });

  it('gives each history run a goal text and starter M. Controller (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run.goalText?.trim()).toBeTruthy();
      expect(run.startedBy).toBe('M. Controller');
    }
  });

  it('gives each history run at least one USER and one ASSISTANT message (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      const roles = run.messages.map((message) => message.role);
      expect(roles).toContain('USER');
      expect(roles).toContain('ASSISTANT');
    }
  });

  it('gives each history run plan steps that are all DONE (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run.steps.length).toBeGreaterThan(0);
      expect(run.steps.filter((step) => step.status !== 'DONE')).toEqual([]);
    }
  });

  it('gives each history run trace events (F-02 AC-20)', () => {
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run.events.length).toBeGreaterThan(0);
    }
  });

  it('seeds the 12 mapping entries with seqNo 1 to 12, part and counterpart (F-02 AC-21)', async () => {
    const response = await GET('/odata/v4/workspace/MappingEntries?$orderby=seqNo', alice);
    const rows = valueOf<{ seqNo: number; part: string; counterpart: string }>(response.data);
    expect(rows.map((row) => row.seqNo)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const row of rows) {
      expect(row.part.trim()).toBeTruthy();
      expect(row.counterpart.trim()).toBeTruthy();
    }
  });

  it('gives every mapping entry a status text with successor and condition (F-02 AC-21)', async () => {
    const response = await GET('/odata/v4/workspace/MappingEntries?$orderby=seqNo', alice);
    const rows = valueOf<{ statusText: string }>(response.data);
    expect(rows).toHaveLength(12);
    for (const row of rows) {
      expect(row.statusText).toMatch(/^Successor: .+\. Condition: .+\.$/);
    }
  });
});
