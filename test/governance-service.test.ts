import path from 'node:path';
import cds from '@sap/cds';
import { entitySets, httpStatus, valueOf } from './helpers/odata';

const { GET, POST } = cds.test(path.join(__dirname, '..'));
const alice = { auth: { username: 'alice', password: '' } };

describe('GovernanceService', () => {
  it('serves the service root (F-01 AC-5)', async () => {
    const response = await GET('/odata/v4/governance', alice);
    expect(response.status).toBe(200);
  });
});

interface SeededAgent {
  code: string;
  purpose: string | null;
  owner: string | null;
  tools: string | null;
  autonomyRule: string | null;
  technicalUser: string;
  allowedActions: string | null;
  companyCodes: string | null;
}

/** Splits a comma-separated list such as '1010,1710'. */
function list(value: string | null): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

describe('GovernanceService projections and seed (F-02)', () => {
  let agents: SeededAgent[];

  beforeAll(async () => {
    const response = await GET('/odata/v4/governance/Agents', alice);
    agents = valueOf<SeededAgent>(response.data);
  });

  it('answers GET Agents with 200 (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/governance/Agents', alice);
    expect(response.status).toBe(200);
  });

  it('answers GET ModelUsageStats with 200 (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/governance/ModelUsageStats', alice);
    expect(response.status).toBe(200);
  });

  it('rejects POST on the read-only TraceEvents with a 4xx status (F-02 AC-9)', async () => {
    const read = await GET('/odata/v4/governance/TraceEvents', alice);
    const status = await httpStatus(POST('/odata/v4/governance/TraceEvents', { text: 'Demo' }, alice));
    // the entity set exists (GET 200), so a 4xx other than 404 comes from the read-only projection
    expect(read.status).toBe(200);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(status).not.toBe(404);
  });

  it('lists exactly the entity sets of the contract in $metadata (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/governance/$metadata', alice);
    expect(entitySets(response.data)).toEqual(
      [
        'Agents',
        'ModelUsageStats',
        'TraceEvents',
        'Runs',
        'Messages',
        'PlanSteps',
        'Proposals',
        'ProposalLines',
        'EvidenceItems',
        'AgentActions',
        'ScheduledChecks',
        'Signals',
      ].sort(),
    );
  });

  it('seeds the five agents with the technical users of the architecture (F-02 AC-11)', () => {
    const users = Object.fromEntries(agents.map((agent) => [agent.code, agent.technicalUser]));
    expect(agents).toHaveLength(5);
    expect(users).toEqual({
      CLOSING_ADVISOR: 'AGENT_CLOSE_01',
      ACCRUALS: 'AGENT_ACCR_01',
      INTERCOMPANY: 'AGENT_ICO_01',
      CASH_MATCHING: 'AGENT_CASH_01',
      RECEIVABLES: 'AGENT_AR_01',
    });
  });

  it('gives every agent purpose, owner, tools, autonomy rule, allowed actions and company codes (F-02 AC-11, R9)', () => {
    const fields = ['purpose', 'owner', 'tools', 'autonomyRule', 'allowedActions', 'companyCodes'] as const;
    const empty = agents.flatMap((agent) => fields.filter((field) => !agent[field]?.trim()).map((field) => `${agent.code}.${field}`));
    expect(agents).toHaveLength(5);
    expect(empty).toEqual([]);
  });

  it('allows every agent company code 1010 (F-02 AC-11, R9)', () => {
    expect(agents).toHaveLength(5);
    for (const agent of agents) {
      expect(list(agent.companyCodes)).toContain('1010');
    }
  });

  it('allows company code 1710 to the intercompany agent only (F-02 AC-11, R9)', () => {
    const with1710 = agents.filter((agent) => list(agent.companyCodes).includes('1710')).map((agent) => agent.code);
    expect(with1710).toEqual(['INTERCOMPANY']);
  });

  it('allows the closing advisor no posting or clearing action (F-02 AC-11, R9)', () => {
    const advisor = agents.find((agent) => agent.code === 'CLOSING_ADVISOR');
    const actions = list(advisor?.allowedActions ?? null);
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.filter((action) => /POST|CLEAR/.test(action))).toEqual([]);
  });
});
