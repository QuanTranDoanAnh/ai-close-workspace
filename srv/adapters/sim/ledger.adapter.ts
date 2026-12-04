import cds from '@sap/cds';
import type {
  AccrualHistoryEntry,
  Amount,
  ClearingRequest,
  JournalEntry,
  LedgerPort,
  OpenItem,
  OpenItemAccountType,
  OpenItemFilter,
  Receipt,
} from '../../ports/ledger.port';

type Row = Record<string, unknown>;
type Runner = { run(query: unknown): Promise<unknown> };

const PORT = 'LedgerPort';
const AMOUNT = /^\d+\.\d{2}$/;
const PERIOD = /^(\d{2})\/(\d{4})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** First and last number of the simulated document number ranges (open question 6). */
const POSTING_RANGE = { first: 100000001, last: 199999999 };
const CLEARING_RANGE = { first: 1400000001, last: 1499999999 };

const RECEIPT_COLUMNS = [
  'ID',
  'companyCode',
  'fiscalPeriod',
  'purchaseOrder',
  'materialDocument',
  'postingDate',
  'supplier',
  'supplierName',
  'description',
  'glAccount',
  'offsetAccount',
  'amount',
  'currency',
  'createdAt',
];
const OPEN_ITEM_COLUMNS = [
  'ID',
  'companyCode',
  'fiscalPeriod',
  'documentNumber',
  'postingDate',
  'dueDate',
  'accountType',
  'businessPartner',
  'businessPartnerName',
  'partnerCompanyCode',
  'reference',
  'glAccount',
  'amount',
  'currency',
];

/** An error of this port: the message starts with the port name (failure contract, R7). */
function failure(cause: string, error?: unknown): Error {
  return new Error(`${PORT}: ${cause}`, error === undefined ? undefined : { cause: error });
}

/** Runs one port operation; any error that is not already a port failure is reported as one (R7). */
async function guarded<T>(operation: string, body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(`${PORT}:`)) {
      throw error;
    }
    throw failure(`${operation} failed: ${error instanceof Error ? error.message : String(error)}`, error);
  }
}

async function readList(runner: Runner, query: unknown): Promise<Row[]> {
  const result = await runner.run(query);
  if (!Array.isArray(result)) {
    throw failure('the simulated store returned no list');
  }
  return result as Row[];
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Decimal amounts pass through as the string the database returns (R4). */
function amount(value: unknown): Amount {
  return typeof value === 'number' ? value.toFixed(2) : text(value);
}

function timestamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : text(value);
}

function toReceipt(row: Row): Receipt {
  return {
    id: text(row.ID),
    companyCode: text(row.companyCode),
    fiscalPeriod: text(row.fiscalPeriod),
    purchaseOrder: text(row.purchaseOrder),
    materialDocument: text(row.materialDocument),
    postingDate: text(row.postingDate),
    supplier: text(row.supplier),
    supplierName: text(row.supplierName),
    description: text(row.description),
    glAccount: text(row.glAccount),
    offsetAccount: text(row.offsetAccount),
    amount: amount(row.amount),
    currency: text(row.currency),
    createdAt: timestamp(row.createdAt),
  };
}

function toOpenItem(row: Row): OpenItem {
  const partner = row.partnerCompanyCode;
  return {
    id: text(row.ID),
    companyCode: text(row.companyCode),
    fiscalPeriod: text(row.fiscalPeriod),
    documentNumber: text(row.documentNumber),
    postingDate: text(row.postingDate),
    dueDate: text(row.dueDate),
    accountType: text(row.accountType) as OpenItemAccountType,
    businessPartner: text(row.businessPartner),
    businessPartnerName: text(row.businessPartnerName),
    partnerCompanyCode: typeof partner === 'string' && partner !== '' ? partner : null,
    reference: text(row.reference),
    glAccount: text(row.glAccount),
    amount: amount(row.amount),
    currency: text(row.currency),
  };
}

/** Normalises `since` to an ISO timestamp; a malformed value fails (R7). */
function normaliseSince(since: string): string {
  const time = new Date(since);
  if (Number.isNaN(time.getTime())) {
    throw failure(`since must be an ISO 8601 timestamp, got '${since}'`);
  }
  return time.toISOString();
}

/** The `months` periods 'MM/YYYY' immediately before `beforePeriod`, oldest first. Calendar arithmetic only. */
function periodsBefore(beforePeriod: string, months: number): string[] {
  const match = PERIOD.exec(beforePeriod);
  if (!match || !Number.isInteger(months) || months < 1) {
    throw failure(`the accrual history needs a period MM/YYYY and a positive number of months, got '${beforePeriod}' and ${months}`);
  }
  const start = Number(match[2]) * 12 + Number(match[1]) - 1;
  const periods: string[] = [];
  for (let index = start - months; index < start; index++) {
    const month = (index % 12) + 1;
    periods.push(`${String(month).padStart(2, '0')}/${Math.floor(index / 12)}`);
  }
  return periods;
}

/** Integer cents of a validated amount string, for the balance check only. */
function cents(value: Amount): number {
  const [whole = '0', fraction = '0'] = value.split('.');
  return Number(whole) * 100 + Number(fraction);
}

/** Validates an entry before any write (AC-21). */
function validateEntry(entry: JournalEntry): void {
  if (!entry.idempotencyKey) {
    throw failure('the entry has no idempotency key');
  }
  if (!entry.lines || entry.lines.length === 0) {
    throw failure('the entry has no lines');
  }
  if (!DATE.test(entry.postingDate) || !PERIOD.test(entry.fiscalPeriod)) {
    throw failure(`the entry needs a posting date YYYY-MM-DD and a period MM/YYYY, got '${entry.postingDate}' and '${entry.fiscalPeriod}'`);
  }
  let debits = 0;
  let credits = 0;
  for (const line of entry.lines) {
    if (!AMOUNT.test(line.debit) || !AMOUNT.test(line.credit)) {
      throw failure(`line ${line.glAccount} has an amount that is not a decimal with two places`);
    }
    debits += cents(line.debit);
    credits += cents(line.credit);
  }
  if (debits !== credits) {
    throw failure(`the entry is not balanced: debits ${(debits / 100).toFixed(2)}, credits ${(credits / 100).toFixed(2)}`);
  }
}

/** The next number of a range after the highest stored one; the sequence lives in the data (INT-10 Reset). */
function nextNumber(highest: unknown, range: { first: number; last: number }): string {
  const last = typeof highest === 'string' && highest !== '' ? Number(highest) : range.first - 1;
  const next = last + 1;
  if (next > range.last) {
    throw failure(`the document number range ending ${range.last} is exhausted`);
  }
  return String(next).padStart(10, '0');
}

/** Runs the work in one database transaction; it rolls back when the work fails. */
function inTransaction<T>(work: (tx: Runner) => Promise<T>): Promise<T> {
  return cds.tx(work) as unknown as Promise<T>;
}

async function highestValue(tx: Runner, entity: string, column: string, where: Record<string, unknown>): Promise<unknown> {
  const rows = await readList(tx, cds.ql.SELECT.from(entity).columns(column).where(where).orderBy(`${column} desc`).limit(1));
  return rows[0]?.[column];
}

/**
 * LedgerPort over the simulated store (AD-05). Reads sim.Receipts, sim.AccrualHistoryEntries and sim.OpenItems;
 * posts to sim.JournalEntries and clears sim.OpenItems with deterministic numbers and idempotency keys (R4, R6).
 */
export class SimLedgerAdapter implements LedgerPort {
  /** Serialises the writes of this process, so two calls never read the same highest number (single instance). */
  private static writes: Promise<unknown> = Promise.resolve();

  private static serialised<T>(work: () => Promise<T>): Promise<T> {
    const result = SimLedgerAdapter.writes.then(work, work);
    SimLedgerAdapter.writes = result.catch(() => undefined);
    return result;
  }

  listUninvoicedReceipts(companyCode: string, fiscalPeriod: string, since?: string): Promise<Receipt[]> {
    return guarded('reading the uninvoiced receipts', async () => {
      const where: Record<string, unknown> = { companyCode, fiscalPeriod };
      if (since !== undefined) {
        where.createdAt = { '>': normaliseSince(since) };
      }
      const query = cds.ql.SELECT.from('sim.Receipts')
        .columns(...RECEIPT_COLUMNS)
        .where(where)
        .orderBy('postingDate', 'materialDocument');
      return (await readList(cds, query)).map(toReceipt);
    });
  }

  listAccrualHistory(companyCode: string, supplier: string, beforePeriod: string, months: number): Promise<AccrualHistoryEntry[]> {
    return guarded('reading the accrual history', async () => {
      const periods = periodsBefore(beforePeriod, months);
      const query = cds.ql.SELECT.from('sim.AccrualHistoryEntries')
        .columns('companyCode', 'fiscalPeriod', 'supplier', 'amount', 'currency')
        .where({ companyCode, supplier, fiscalPeriod: { in: periods } });
      const rows = await readList(cds, query);
      return rows
        .map((row) => ({
          companyCode: text(row.companyCode),
          fiscalPeriod: text(row.fiscalPeriod),
          supplier: text(row.supplier),
          amount: amount(row.amount),
          currency: text(row.currency),
        }))
        .sort((a, b) => periods.indexOf(a.fiscalPeriod) - periods.indexOf(b.fiscalPeriod));
    });
  }

  listIntercompanyItems(companyCode: string, partnerCompanyCode: string, fiscalPeriod: string): Promise<OpenItem[]> {
    return guarded('reading the intercompany items', async () => {
      const read = (own: string, partner: string): Promise<Row[]> =>
        readList(
          cds,
          cds.ql.SELECT.from('sim.OpenItems')
            .columns(...OPEN_ITEM_COLUMNS)
            .where({ companyCode: own, partnerCompanyCode: partner, fiscalPeriod, isCleared: false }),
        );
      const rows = [...(await read(companyCode, partnerCompanyCode)), ...(await read(partnerCompanyCode, companyCode))];
      return rows
        .map(toOpenItem)
        .sort((a, b) => a.companyCode.localeCompare(b.companyCode) || a.documentNumber.localeCompare(b.documentNumber));
    });
  }

  listOpenItems(companyCode: string, accountType: OpenItemAccountType, filter: OpenItemFilter): Promise<OpenItem[]> {
    return guarded('reading the open items', async () => {
      const where: Record<string, unknown> = { companyCode, accountType, isCleared: false };
      if (filter.businessPartner !== undefined) {
        where.businessPartner = filter.businessPartner;
      }
      if (filter.amount !== undefined) {
        where.amount = filter.amount;
      }
      if (filter.reference !== undefined) {
        where.reference = filter.reference;
      }
      const query = cds.ql.SELECT.from('sim.OpenItems')
        .columns(...OPEN_ITEM_COLUMNS)
        .where(where)
        .orderBy('documentNumber');
      return (await readList(cds, query)).map(toOpenItem);
    });
  }

  postJournalEntry(entry: JournalEntry): Promise<string> {
    return SimLedgerAdapter.serialised(() =>
      guarded('posting the journal entry', () =>
        inTransaction(async (tx) => {
          const known = await highestValue(tx, 'sim.JournalEntries', 'documentNumber', { idempotencyKey: entry.idempotencyKey });
          if (typeof known === 'string' && known !== '') {
            return known;
          }
          validateEntry(entry);
          const highest = await highestValue(tx, 'sim.JournalEntries', 'documentNumber', {
            companyCode: entry.companyCode,
            documentNumber: { between: String(POSTING_RANGE.first).padStart(10, '0'), and: String(POSTING_RANGE.last).padStart(10, '0') },
          });
          const documentNumber = nextNumber(highest, POSTING_RANGE);
          const rows = entry.lines.map((line) => ({
            ID: cds.utils.uuid(),
            companyCode: entry.companyCode,
            fiscalPeriod: entry.fiscalPeriod,
            documentNumber,
            postingDate: entry.postingDate,
            glAccount: line.glAccount,
            debit: line.debit,
            credit: line.credit,
            currency: entry.currency,
            reference: entry.reference,
            postedBy: entry.postedBy,
            idempotencyKey: entry.idempotencyKey,
          }));
          await tx.run(cds.ql.INSERT.into('sim.JournalEntries').entries(rows));
          return documentNumber;
        }),
      ),
    );
  }

  clearOpenItem(request: ClearingRequest): Promise<string> {
    return SimLedgerAdapter.serialised(() =>
      guarded('clearing the open item', () =>
        inTransaction(async (tx) => {
          if (!request.idempotencyKey) {
            throw failure(`the clearing of open item ${request.documentNumber} has no idempotency key`);
          }
          const known = await highestValue(tx, 'sim.OpenItems', 'clearingDocument', { clearingIdempotencyKey: request.idempotencyKey });
          if (typeof known === 'string' && known !== '') {
            return known;
          }
          const { companyCode, documentNumber } = request;
          const items = await readList(
            tx,
            cds.ql.SELECT.from('sim.OpenItems').columns('ID', 'isCleared').where({ companyCode, documentNumber }),
          );
          const item = items[0];
          if (!item) {
            throw failure(`open item ${documentNumber} does not exist in company code ${companyCode}`);
          }
          if (item.isCleared === true || item.isCleared === 1) {
            throw failure(`open item ${documentNumber} in company code ${companyCode} is already cleared`);
          }
          const highest = await highestValue(tx, 'sim.OpenItems', 'clearingDocument', { companyCode, clearingDocument: { '!=': null } });
          const clearingDocument = nextNumber(highest, CLEARING_RANGE);
          await tx.run(
            cds.ql.UPDATE.entity('sim.OpenItems')
              .set({ isCleared: true, clearingDocument, clearingIdempotencyKey: request.idempotencyKey })
              .where({ ID: item.ID }),
          );
          return clearingDocument;
        }),
      ),
    );
  }
}
