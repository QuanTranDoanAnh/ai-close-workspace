import cds from '@sap/cds';
import { startMockBank } from '../../mock-bank/server';
import type { MockBank } from '../../mock-bank/server';
import { elementsOf, loadModel } from '../helpers/model';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Values of the one seeded bank line (db/data/sim-BankLines.csv). */
const SEEDED_LINE = {
  ID: '000000f0-0000-4000-8000-000000000001',
  companyCode: '1010',
  houseBank: 'DEMO1',
  valueDate: '2026-10-02',
  businessPartner: 'DC03',
  payerName: 'Demo Customer 03',
  reference: 'TRF-77310',
  amount: '6480.00',
  currency: 'EUR',
};

const FORBIDDEN_IDENTITY = /\bsap\b|joule|@|password|secret/i;

describe('mock bank (mock-bank/server)', () => {
  let bank: MockBank;
  let startedAt: string;
  let closed = false;
  const logged: string[] = [];

  beforeAll(async () => {
    const logger = cds.log('mock-bank') as unknown as Record<string, unknown>;
    for (const level of ['trace', 'debug', 'info', 'log', 'warn', 'error']) {
      if (typeof logger[level] === 'function') {
        jest.spyOn(logger as Record<string, (...args: unknown[]) => void>, level).mockImplementation((...args: unknown[]) => {
          logged.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
        });
      }
    }
    bank = await startMockBank({ port: 0 });
    await pause(20);
    startedAt = new Date().toISOString();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (!closed && bank) {
      await bank.close();
    }
  });

  async function get(pathAndQuery: string): Promise<Response> {
    return fetch(`${bank.url}${pathAndQuery}`);
  }

  it('listens on 127.0.0.1 only (F-03 AC-27, TEST-04)', () => {
    expect(new URL(bank.url).hostname).toBe('127.0.0.1');
  });

  it('answers GET /statement-lines?companyCode=1010 with 200 and JSON (F-03 AC-25)', async () => {
    const response = await get('/statement-lines?companyCode=1010');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
  });

  it('serves the one seeded line of 1010 with amount "6480.00" as a string (F-03 AC-25, R4)', async () => {
    const body = (await (await get('/statement-lines?companyCode=1010')).json()) as Record<string, unknown>[];
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject(SEEDED_LINE);
  });

  it('names every element of the line as sim.BankLines does (F-03 AC-25)', async () => {
    const body = (await (await get('/statement-lines?companyCode=1010')).json()) as Record<string, unknown>[];
    const elements = Object.keys(elementsOf(await loadModel(), 'sim.BankLines'));
    expect(body).toHaveLength(1);
    expect(Object.keys(body[0] ?? {}).filter((key) => !elements.includes(key))).toEqual([]);
  });

  it('answers companyCode=1710 with 200 and [] (F-03 AC-26)', async () => {
    const response = await get('/statement-lines?companyCode=1710');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('answers a since after the start with 200 and [] (F-03 AC-26)', async () => {
    const response = await get(`/statement-lines?companyCode=1010&since=${encodeURIComponent(startedAt)}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('answers a request without companyCode with 400 (F-03 AC-26)', async () => {
    expect((await get('/statement-lines')).status).toBe(400);
  });

  it('answers since=yesterday with 400 (F-03 AC-26)', async () => {
    expect((await get('/statement-lines?companyCode=1010&since=yesterday')).status).toBe(400);
  });

  it('answers POST /statement-lines with 405 and Allow: GET (F-03 AC-26)', async () => {
    const response = await fetch(`${bank.url}/statement-lines`, { method: 'POST', body: '{}' });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
  });

  it('answers GET /unknown with 404 (F-03 AC-26)', async () => {
    expect((await get('/unknown')).status).toBe(404);
  });

  it('serves no SAP or Joule identity, e-mail address or credential (F-03 AC-28, R8)', async () => {
    const text = await (await get('/statement-lines?companyCode=1010')).text();
    expect(text).not.toMatch(FORBIDDEN_IDENTITY);
  });

  it('logs no SAP or Joule identity, e-mail address or credential (F-03 AC-28, R8)', () => {
    expect(logged.filter((line) => FORBIDDEN_IDENTITY.test(line))).toEqual([]);
  });

  it('stops when closed (F-03 AC-27, TEST-04)', async () => {
    closed = true;
    await expect(bank.close()).resolves.toBeUndefined();
  });
});
