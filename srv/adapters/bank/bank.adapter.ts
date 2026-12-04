import cds from '@sap/cds';
import type { BankLine, BankPort } from '../../ports/bank.port';

const LOG = cds.log('bank-adapter');
const PORT = 'BankPort';
const SERVICE = 'bankMock';
const AMOUNT = /^-?\d+\.\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FIELDS = [
  'ID',
  'companyCode',
  'houseBank',
  'valueDate',
  'businessPartner',
  'payerName',
  'reference',
  'amount',
  'currency',
  'createdAt',
] as const;

type Remote = { send(request: { method: string; path: string }): Promise<unknown> };
type RemoteConfig = { kind?: string; credentials?: Record<string, unknown> };

class BankFailure extends Error {}

/** One statement line as the mock bank sends it, with the element names of sim.BankLines. */
type WireLine = Record<(typeof FIELDS)[number], string>;

/** Checks that every field of a line is a string; reports the ones that are not. */
function invalidFields(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) {
    return [...FIELDS];
  }
  const line = value as Record<string, unknown>;
  return FIELDS.filter((field) => typeof line[field] !== 'string');
}

/** Validates one line of the answer and maps it to the port shape; values unchanged (R4). */
function toBankLine(value: unknown, companyCode: string, index: number): BankLine {
  const invalid = invalidFields(value);
  if (invalid.length > 0) {
    throw new BankFailure(`${PORT}: line ${index + 1} of the bank answer has no valid ${invalid.join(', ')}`);
  }
  const line = value as WireLine;
  if (!AMOUNT.test(line.amount) || !DATE.test(line.valueDate) || line.companyCode !== companyCode) {
    throw new BankFailure(`${PORT}: line ${index + 1} of the bank answer has an invalid amount, value date or company code`);
  }
  return {
    id: line.ID,
    companyCode: line.companyCode,
    houseBank: line.houseBank,
    valueDate: line.valueDate,
    businessPartner: line.businessPartner,
    payerName: line.payerName,
    reference: line.reference,
    amount: line.amount,
    currency: line.currency,
    createdAt: line.createdAt,
  };
}

/** Validates the whole answer: one invalid line fails the call, no partial data (R7, AC-24). */
function toBankLines(body: unknown, companyCode: string): BankLine[] {
  if (!Array.isArray(body)) {
    throw new BankFailure(`${PORT}: the bank service answered with something other than a list of statement lines`);
  }
  return body.map((line: unknown, index) => toBankLine(line, companyCode, index));
}

/** Translates an error of the remote call into a plain-language port failure. */
function toFailure(error: unknown, timeoutMs: number): Error {
  if (error instanceof BankFailure) {
    return error;
  }
  const reason = (error as { reason?: { response?: { status?: unknown } } } | null)?.reason;
  const status = reason?.response?.status;
  const message = error instanceof Error ? error.message : String(error);
  if (typeof status === 'number') {
    return new Error(`${PORT}: the bank service answered with status ${status}`, { cause: error });
  }
  if (/timeout|aborted/i.test(message)) {
    return new Error(`${PORT}: the bank service did not answer within ${timeoutMs / 1000} seconds`, { cause: error });
  }
  return new Error(`${PORT}: the bank service could not be reached: ${message}`, { cause: error });
}

/**
 * BankPort over the mock bank service, used in both modes (architecture 5.6). The address comes from
 * cds.env.requires.bankMock: credentials.url locally, the destination BANK_MOCK on BTP (SRV-12, BTP-08).
 */
export class BankAdapter implements BankPort {
  private remote?: Promise<Remote>;

  /** Connects once per instance, with the configuration as it is at the first call. */
  private connect(): Promise<Remote> {
    if (!this.remote) {
      const config = (cds.env.requires as unknown as Record<string, RemoteConfig | undefined>)[SERVICE];
      if (!config?.credentials) {
        return Promise.reject(new BankFailure(`${PORT}: cds.requires.${SERVICE} is not configured`));
      }
      const options = { kind: config.kind ?? 'rest', credentials: { ...config.credentials } };
      this.remote = cds.connect.to(SERVICE, options) as unknown as Promise<Remote>;
    }
    return this.remote;
  }

  private timeoutMs(): number {
    const config = (cds.env.requires as unknown as Record<string, RemoteConfig | undefined>)[SERVICE];
    const timeout = Number(config?.credentials?.requestTimeout);
    return Number.isFinite(timeout) && timeout > 0 ? timeout : 60000;
  }

  async listBankLines(companyCode: string, since?: string): Promise<BankLine[]> {
    try {
      const remote = await this.connect();
      const query = new URLSearchParams({ companyCode });
      if (since !== undefined) {
        query.set('since', since);
      }
      const body = await remote.send({ method: 'GET', path: `/statement-lines?${query.toString()}` });
      return toBankLines(body, companyCode);
    } catch (error) {
      const failure = toFailure(error, this.timeoutMs());
      LOG.error(failure.message);
      throw failure;
    }
  }
}
