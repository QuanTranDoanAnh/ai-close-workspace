import path from 'node:path';
import cds from '@sap/cds';
import { entitySets, valueOf } from './helpers/odata';

const { GET } = cds.test(path.join(__dirname, '..'));
const alice = { auth: { username: 'alice', password: '' } };

describe('DemoAdminService', () => {
  it('serves the service root (F-01 AC-5)', async () => {
    const response = await GET('/odata/v4/demo-admin', alice);
    expect(response.status).toBe(200);
  });
});

describe('DemoAdminService projections and seed (F-02)', () => {
  let settings: Map<string, string>;

  beforeAll(async () => {
    const response = await GET('/odata/v4/demo-admin/Settings', alice);
    settings = new Map(valueOf<{ code: string; value: string }>(response.data).map((row) => [row.code, row.value]));
  });

  it('answers GET Settings with 200 (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/demo-admin/Settings', alice);
    expect(response.status).toBe(200);
  });

  it('answers GET MappingEntries with 200 (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/demo-admin/MappingEntries', alice);
    expect(response.status).toBe(200);
  });

  it('lists exactly Settings and MappingEntries in $metadata (F-02 AC-9)', async () => {
    const response = await GET('/odata/v4/demo-admin/$metadata', alice);
    expect(entitySets(response.data)).toEqual(['MappingEntries', 'Settings']);
  });

  it('seeds exactly the eight setting codes, including the P&L account ranges and the two defaults (F-02 AC-10, F-04 AC-2, INT-01 Q1)', () => {
    expect([...settings.keys()].sort()).toEqual([
      'AUTO_POST_LIMIT',
      'CUSTOMER_RULE',
      'DEFAULT_COMPANY_CODE',
      'DEFAULT_FISCAL_PERIOD',
      'MODE',
      'PNL_ACCOUNT_RANGES',
      'SCENE',
      'SCRIPTED',
    ]);
  });

  it('seeds the default company code 1010 and the default period 10/2026 (INT-01 Q1)', () => {
    expect([settings.get('DEFAULT_COMPANY_CODE'), settings.get('DEFAULT_FISCAL_PERIOD')]).toEqual(['1010', '10/2026']);
  });

  it('seeds the auto-post limit 25000.00 (F-02 AC-10, R1)', () => {
    expect(settings.get('AUTO_POST_LIMIT')).toBe('25000.00');
  });

  it('seeds the P&L account ranges 40000000-89999999 (F-04 AC-30, R13)', () => {
    expect(settings.get('PNL_ACCOUNT_RANGES')).toBe('40000000-89999999');
  });

  it('seeds mode SIMULATED, scene 1 and scripted true (F-02 AC-10)', () => {
    expect(settings.get('MODE')).toBe('SIMULATED');
    expect(settings.get('SCENE')).toBe('1');
    expect(settings.get('SCRIPTED')).toBe('true');
  });

  it('seeds a customer rule naming both closing tasks of scene 4 (F-02 AC-10)', () => {
    const rule = settings.get('CUSTOMER_RULE') ?? '';
    expect(rule).toContain('Confirm inventory valuation');
    expect(rule).toContain('Post goods-in-transit adjustments');
  });
});
