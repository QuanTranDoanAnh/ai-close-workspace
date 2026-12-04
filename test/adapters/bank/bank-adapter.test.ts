import cds from '@sap/cds';
import { bindPorts } from '../../../srv/adapters/index';
import type { BankPort } from '../../../srv/ports/bank.port';
import { startMockBank } from '../../../mock-bank/server';
import type { MockBank } from '../../../mock-bank/server';
import type { StandIn } from '../../helpers/http-stand-in';
import { answerJson, startStandIn, unusedLocalUrl } from '../../helpers/http-stand-in';

interface BankMockConfig {
  credentials?: { url?: string };
}

/** Points the configured bankMock service (cds.env.requires.bankMock) at a local address. */
function pointBankMockAt(url: string): void {
  const config = (cds.env.requires as unknown as Record<string, BankMockConfig | undefined>).bankMock;
  if (!config?.credentials) {
    throw new Error('cds.env.requires.bankMock.credentials is not configured');
  }
  config.credentials.url = url;
}

/** A bank port bound after the configuration points at the given address. */
function bankPortAt(url: string): BankPort {
  pointBankMockAt(url);
  return bindPorts('SIMULATED').bank;
}

const VALID_LINE = {
  ID: '000000f0-0000-4000-8000-000000000001',
  companyCode: '1010',
  houseBank: 'DEMO1',
  valueDate: '2026-10-02',
  businessPartner: 'DC03',
  payerName: 'Demo Customer 03',
  reference: 'TRF-77310',
  amount: '6480.00',
  currency: 'EUR',
  createdAt: '2026-10-02T08:00:00.000Z',
};

describe('BankAdapter (BankPort)', () => {
  describe('against the mock bank', () => {
    let bank: MockBank;
    let closed = false;

    beforeAll(async () => {
      bank = await startMockBank({ port: 0 });
    });

    afterAll(async () => {
      if (!closed && bank) {
        await bank.close();
      }
    });

    it('reads exactly the one seeded line of 1010 with all values unchanged (F-03 AC-15, R4)', async () => {
      const lines = await bankPortAt(bank.url).listBankLines('1010');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        id: '000000f0-0000-4000-8000-000000000001',
        companyCode: '1010',
        businessPartner: 'DC03',
        payerName: 'Demo Customer 03',
        reference: 'TRF-77310',
        amount: '6480.00',
        currency: 'EUR',
        valueDate: '2026-10-02',
        houseBank: 'DEMO1',
      });
    });

    it('returns an empty list for company code 1710 (F-03 AC-15)', async () => {
      await expect(bankPortAt(bank.url).listBankLines('1710')).resolves.toEqual([]);
    });

    it('runs the mock bank on 127.0.0.1 and stops it (F-03 AC-27, TEST-04)', async () => {
      expect(new URL(bank.url).hostname).toBe('127.0.0.1');
      closed = true;
      await expect(bank.close()).resolves.toBeUndefined();
    });
  });

  describe('failures', () => {
    const standIns: StandIn[] = [];
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
      errorSpy = jest.spyOn(cds.log('bank-adapter'), 'error');
    });

    afterEach(() => {
      errorSpy.mockRestore();
    });

    afterAll(async () => {
      await Promise.all(standIns.map((standIn) => standIn.close()));
    });

    async function standIn(handler: Parameters<typeof startStandIn>[0]): Promise<StandIn> {
      const started = await startStandIn(handler);
      standIns.push(started);
      return started;
    }

    it('fails within 5 seconds when nothing listens at the address (F-03 AC-23, R7)', async () => {
      const port = bankPortAt(await unusedLocalUrl());
      const started = Date.now();
      await expect(port.listBankLines('1010')).rejects.toThrow(/^BankPort:/);
      expect(Date.now() - started).toBeLessThan(5000);
    });

    it('writes exactly one log entry through cds.log when nothing listens (F-03 AC-23, R7)', async () => {
      const port = bankPortAt(await unusedLocalUrl());
      await expect(port.listBankLines('1010')).rejects.toThrow(/^BankPort:/);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it('gives up after the 5-second timeout when the service never answers (F-03 AC-23, R7)', async () => {
      const hanging = await standIn(() => undefined);
      const port = bankPortAt(hanging.url);
      const started = Date.now();
      await expect(port.listBankLines('1010')).rejects.toThrow(/^BankPort:/);
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(4500);
      expect(elapsed).toBeLessThanOrEqual(6000);
    });

    it('fails on an answer with status 500 (F-03 AC-24, R7)', async () => {
      const failing = await standIn(answerJson(500, { error: 'internal error' }));
      await expect(bankPortAt(failing.url).listBankLines('1010')).rejects.toThrow(/^BankPort:/);
    });

    it('fails on a 200 answer in which one line has no amount, returning no partial data (F-03 AC-24, R7)', async () => {
      const { amount: _amount, ...lineWithoutAmount } = { ...VALID_LINE, ID: '000000f0-0000-4000-8000-000000000002' };
      const malformed = await standIn(answerJson(200, [VALID_LINE, lineWithoutAmount]));
      await expect(bankPortAt(malformed.url).listBankLines('1010')).rejects.toThrow(/^BankPort:/);
    });
  });
});
