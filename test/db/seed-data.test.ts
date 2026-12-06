import fs from 'node:fs';
import path from 'node:path';
import cds from '@sap/cds';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents, parseCsv, readRows, servedElements } from '../helpers/seed';

cds.test(ROOT);

const DATA_DIR = path.join(ROOT, 'db', 'data');
const PERIOD = '10/2026';
const LIMIT = cents('25000.00');
const ABOVE_LIMIT = cents('48200.00');
const SCENE_5_RECEIPT = cents('12400.00');

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

function isIntercompany(item: Row): boolean {
  return (
    (item.companyCode === '1010' && item.partnerCompanyCode === '1710') ||
    (item.companyCode === '1710' && item.partnerCompanyCode === '1010')
  );
}

/** Intercompany items of 1010 and 1710 grouped by reference. */
async function intercompanyByReference(): Promise<Map<string, Row[]>> {
  const items = (await readRows('sim.OpenItems')).filter((item) => isIntercompany(item) && item.isCleared !== true);
  const groups = new Map<string, Row[]>();
  for (const item of items) {
    const key = String(item.reference);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

/** Intercompany items whose reference has no item in the other company code. */
async function unmatchedIntercompanyItems(): Promise<Row[]> {
  const groups = await intercompanyByReference();
  return [...groups.values()].filter((group) => new Set(group.map((item) => item.companyCode)).size < 2).flat();
}

/** The one incoming bank payment of the seed. */
async function incomingPayments(): Promise<Row[]> {
  return (await readRows('sim.BankLines')).filter((line) => cents(line.amount) > 0);
}

/** Uncleared open items with the business partner and amount of a bank line. */
async function openItemsMatchingPartnerAndAmount(line: Row): Promise<Row[]> {
  const items = await readRows('sim.OpenItems');
  return items.filter(
    (item) => item.isCleared !== true && item.businessPartner === line.businessPartner && cents(item.amount) === cents(line.amount),
  );
}

describe('seeded closing tasks (sim.ClosingTasks)', () => {
  it('seeds 42 closing tasks for company code 1010 in 10/2026 (F-02 AC-12)', async () => {
    expect(await readRows('sim.ClosingTasks', { companyCode: '1010', fiscalPeriod: PERIOD })).toHaveLength(42);
  });

  it('leaves exactly 5 of the 42 tasks open (F-02 AC-12)', async () => {
    const tasks = await readRows('sim.ClosingTasks', { companyCode: '1010' });
    expect(tasks).toHaveLength(42);
    expect(tasks.filter((task) => task.isOpen === true)).toHaveLength(5);
  });

  it('gives every task an owner, an owner team and a sequence number (F-02 AC-12)', async () => {
    const tasks = await readRows('sim.ClosingTasks');
    expect(tasks).toHaveLength(42);
    expect(tasks.filter((task) => isBlank(task.owner) || isBlank(task.ownerTeam) || typeof task.seqNo !== 'number')).toEqual([]);
  });

  it('points every predecessor to an existing task (F-02 AC-12)', async () => {
    const tasks = await readRows('sim.ClosingTasks');
    const ids = new Set(tasks.map((task) => task.ID));
    expect(tasks).toHaveLength(42);
    expect(tasks.filter((task) => !isBlank(task.predecessor_ID) && !ids.has(task.predecessor_ID))).toEqual([]);
  });

  it('contains no dependency cycle (F-02 AC-12)', async () => {
    const tasks = await readRows('sim.ClosingTasks');
    const predecessorOf = new Map(tasks.map((task) => [task.ID, task.predecessor_ID]));
    const inCycle = tasks.filter((task) => {
      let current: unknown = task.ID;
      for (let step = 0; step <= tasks.length; step++) {
        current = predecessorOf.get(current);
        if (isBlank(current)) {
          return false;
        }
      }
      return true;
    });
    expect(tasks).toHaveLength(42);
    expect(inCycle).toEqual([]);
  });

  it('keeps Confirm inventory valuation open behind its open predecessor of another team (F-02 AC-13)', async () => {
    const [confirm] = await readRows('sim.ClosingTasks', { title: 'Confirm inventory valuation' });
    const [predecessor] = await readRows('sim.ClosingTasks', { ID: confirm?.predecessor_ID ?? '' });
    expect(confirm?.isOpen).toBe(true);
    expect(predecessor?.title).toBe('Post goods-in-transit adjustments');
    expect(predecessor?.isOpen).toBe(true);
    expect(predecessor?.ownerTeam).not.toBe(confirm?.ownerTeam);
  });
});

describe('seeded receipts (sim.Receipts)', () => {
  it('seeds 8 goods-received-not-invoiced items in EUR for 1010 in 10/2026 (F-02 AC-14)', async () => {
    const receipts = await readRows('sim.Receipts', { companyCode: '1010', fiscalPeriod: PERIOD });
    expect(receipts).toHaveLength(8);
    expect(receipts.map((receipt) => receipt.currency)).toEqual(Array(8).fill('EUR'));
  });

  it('puts 7 receipts at or below the limit and one at 48,200.00 (F-02 AC-14, R1)', async () => {
    const amounts = (await readRows('sim.Receipts', { companyCode: '1010', fiscalPeriod: PERIOD })).map((r) => cents(r.amount));
    expect(amounts.filter((amount) => amount <= LIMIT)).toHaveLength(7);
    expect(amounts.filter((amount) => amount > LIMIT)).toEqual([ABOVE_LIMIT]);
  });

  it('puts exactly one receipt at the limit of 25,000.00 (F-02 AC-14, R1)', async () => {
    const amounts = (await readRows('sim.Receipts', { companyCode: '1010', fiscalPeriod: PERIOD })).map((r) => cents(r.amount));
    expect(amounts).toHaveLength(8);
    expect(amounts.filter((amount) => amount === LIMIT)).toHaveLength(1);
  });

  it('has no receipt of 12,400.00 before the scene 5 injection (F-02 AC-14)', async () => {
    const amounts = (await readRows('sim.Receipts')).map((receipt) => cents(receipt.amount));
    expect(amounts).toHaveLength(8);
    expect(amounts).not.toContain(SCENE_5_RECEIPT);
  });
});

describe('seeded accrual history (sim.AccrualHistoryEntries)', () => {
  it('gives the supplier of 48,200.00 three months 07 to 09/2026 averaging exactly 16,100.00 (F-02 AC-15, R13)', async () => {
    const receipt = (await readRows('sim.Receipts')).find((r) => cents(r.amount) === ABOVE_LIMIT);
    const history = await readRows('sim.AccrualHistoryEntries', { supplier: receipt?.supplier ?? '' });
    const total = history.reduce((sum, entry) => sum + cents(entry.amount), 0);
    expect(history.map((entry) => entry.fiscalPeriod).sort()).toEqual(['07/2026', '08/2026', '09/2026']);
    expect(total).toBe(cents('48300.00'));
  });

  it('puts 48,200.00 above twice the three-month average of 32,200.00 (F-02 AC-15, R13)', async () => {
    const receipt = (await readRows('sim.Receipts')).find((r) => cents(r.amount) === ABOVE_LIMIT);
    const history = await readRows('sim.AccrualHistoryEntries', { supplier: receipt?.supplier ?? '' });
    const total = history.reduce((sum, entry) => sum + cents(entry.amount), 0);
    expect(history).toHaveLength(3);
    // amount > 2 x (total / 3), compared in integer cents
    expect(3 * cents(receipt?.amount)).toBeGreaterThan(2 * total);
  });

  it('keeps each of the other seven receipts at most twice its supplier average (F-02 AC-15, R13)', async () => {
    const receipts = (await readRows('sim.Receipts', { companyCode: '1010', fiscalPeriod: PERIOD })).filter(
      (receipt) => cents(receipt.amount) !== ABOVE_LIMIT,
    );
    const history = await readRows('sim.AccrualHistoryEntries');
    const anomalies = receipts.filter((receipt) => {
      const entries = history.filter((entry) => entry.supplier === receipt.supplier);
      const total = entries.reduce((sum, entry) => sum + cents(entry.amount), 0);
      return entries.length !== 3 || 3 * cents(receipt.amount) > 2 * total;
    });
    expect(receipts).toHaveLength(7);
    expect(anomalies).toEqual([]);
  });

  it('stores no average in the accrual history (F-02 AC-15, R13)', () => {
    const elements = Object.keys(servedElements('sim.AccrualHistoryEntries'));
    expect(elements).toContain('amount');
    expect(elements.filter((name) => /avg|average|mean/i.test(name))).toEqual([]);
  });
});

describe('seeded intercompany open items (sim.OpenItems)', () => {
  it('leaves exactly one unmatched intercompany item: a 1010 receivable of 3,150.00 (F-02 AC-16, R2)', async () => {
    const unmatched = await unmatchedIntercompanyItems();
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]).toMatchObject({ companyCode: '1010', partnerCompanyCode: '1710', accountType: 'CUSTOMER' });
    expect(cents(unmatched[0]?.amount)).toBe(cents('3150.00'));
  });

  it('has no other intercompany difference (F-02 AC-16, R2)', async () => {
    const pairs = [...(await intercompanyByReference()).values()].filter((group) => group.length > 1);
    const different = pairs.filter((group) => new Set(group.map((item) => cents(item.amount))).size > 1);
    expect(pairs.length).toBeGreaterThan(0);
    expect(different).toEqual([]);
  });
});

describe('seeded bank line (sim.BankLines)', () => {
  it('seeds exactly one incoming payment (F-02 AC-17, R10)', async () => {
    expect(await incomingPayments()).toHaveLength(1);
  });

  it('matches no open item on amount and reference, so it cannot be auto-matched (F-02 AC-17, R10)', async () => {
    const [line] = await incomingPayments();
    const items = await readRows('sim.OpenItems');
    expect(line).toBeDefined();
    expect(items.filter((item) => item.reference === line?.reference && cents(item.amount) === cents(line?.amount))).toEqual([]);
  });

  it('has exactly one open customer invoice in 1010 with its business partner and amount (F-02 AC-17, R10)', async () => {
    const [line] = await incomingPayments();
    const matches = await openItemsMatchingPartnerAndAmount(line ?? {});
    expect(line).toBeDefined();
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ companyCode: '1010', accountType: 'CUSTOMER' });
    expect(isBlank(matches[0]?.partnerCompanyCode)).toBe(true);
  });
});

describe('seeded runtime state for 10/2026', () => {
  it('has no journal entry for 10/2026 (F-02 AC-18)', async () => {
    expect(await readRows('sim.JournalEntries', { fiscalPeriod: PERIOD })).toEqual([]);
  });

  it('has no run for 10/2026 (F-02 AC-18)', async () => {
    expect(await readRows('closeworkspace.Runs', { fiscalPeriod: PERIOD })).toEqual([]);
  });

  it.each(['Proposals', 'Handoffs', 'ScheduledChecks', 'Signals', 'ModelUsageStats'])(
    'has no %s row for a run of 10/2026 (F-02 AC-18)',
    async (entity) => {
      const result: unknown = await cds.run(cds.ql.SELECT.from(`closeworkspace.${entity}`).where('run.fiscalPeriod =', PERIOD));
      expect(result).toEqual([]);
    },
  );
});

describe('storyline candidates for postings and clearings', () => {
  /** Counts the candidates of the seed; the counting is test code only (no policy logic). */
  async function candidates(): Promise<{ accrualsWithin: number; accrualsAbove: number; intercompany: number; clearings: number }> {
    const [limitSetting] = await readRows('closeworkspace.Settings', { code: 'AUTO_POST_LIMIT' });
    const limit = cents(limitSetting?.value);
    const amounts = (await readRows('sim.Receipts', { companyCode: '1010', fiscalPeriod: PERIOD })).map((r) => cents(r.amount));
    const intercompany = (await unmatchedIntercompanyItems()).filter((item) => item.partnerCompanyCode === '1710').length;
    let clearings = 0;
    for (const line of await incomingPayments()) {
      clearings += (await openItemsMatchingPartnerAndAmount(line)).length === 1 ? 1 : 0;
    }
    return {
      accrualsWithin: amounts.filter((amount) => amount <= limit).length,
      accrualsAbove: amounts.filter((amount) => amount > limit).length,
      intercompany,
      clearings,
    };
  }

  it('yields 8 accrual candidates, 1 intercompany correction and 1 clearing (F-02 AC-19)', async () => {
    const c = await candidates();
    expect({ accruals: c.accrualsWithin + c.accrualsAbove, intercompany: c.intercompany, clearings: c.clearings }).toEqual({
      accruals: 8,
      intercompany: 1,
      clearings: 1,
    });
  });

  it('puts 8 of the 10 candidates within the automatic rules and holds 2 (F-02 AC-19, R1, R2, R10)', async () => {
    const c = await candidates();
    const total = c.accrualsWithin + c.accrualsAbove + c.intercompany + c.clearings;
    const automatic = c.accrualsWithin + c.clearings;
    expect({ total, automatic, held: total - automatic }).toEqual({ total: 10, automatic: 8, held: 2 });
  });

  it('reaches 11 postings and clearings, 9 without a decision, with the 12,400.00 receipt of scene 5 (F-02 AC-19)', async () => {
    const c = await candidates();
    const [limitSetting] = await readRows('closeworkspace.Settings', { code: 'AUTO_POST_LIMIT' });
    const scene5Automatic = SCENE_5_RECEIPT <= cents(limitSetting?.value) ? 1 : 0;
    const total = c.accrualsWithin + c.accrualsAbove + c.intercompany + c.clearings + 1;
    const automatic = c.accrualsWithin + c.clearings + scene5Automatic;
    expect({ total, automatic }).toEqual({ total: 11, automatic: 9 });
  });
});

describe('seed files (db/data)', () => {
  const files = (): string[] => (fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR).filter((file) => file.endsWith('.csv')) : []);
  const read = (file: string): string => fs.readFileSync(path.join(DATA_DIR, file), 'utf8');

  it('names every seed file <namespace>-<Entity>.csv (F-02 AC-22)', () => {
    const all = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR) : [];
    expect(all.length).toBeGreaterThanOrEqual(12);
    expect(all.filter((file) => !/^(closeworkspace|sim)-[A-Z][A-Za-z]+\.csv$/.test(file))).toEqual([]);
  });

  it('heads every seed file with element names of its entity, keys included (F-02 AC-22)', () => {
    const problems = files().flatMap((file) => {
      const elements = servedElements(file.replace(/\.csv$/, '').replace('-', '.'));
      const columns = Object.entries(elements)
        .filter(([, el]) => el.type !== 'cds.Association' && el.type !== 'cds.Composition')
        .map(([name]) => name);
      const keys = Object.entries(elements)
        .filter(([, el]) => el.key === true && el.type !== 'cds.Association')
        .map(([name]) => name);
      const { header } = parseCsv(read(file));
      return [
        ...(Object.keys(elements).length > 0 ? [] : [`${file}: no entity`]),
        ...header.filter((name) => !columns.includes(name)).map((name) => `${file}: unknown column ${name}`),
        ...keys.filter((key) => !header.includes(key)).map((key) => `${file}: missing key ${key}`),
        ...(new Set(header).size === header.length ? [] : [`${file}: duplicate column`]),
      ];
    });
    expect(files().length).toBeGreaterThanOrEqual(12);
    expect(problems).toEqual([]);
  });

  it('contains no e-mail address, password or client secret (F-02 AC-22, R8)', () => {
    const found = files().filter((file) => /@[a-z0-9-]+\.[a-z]|password|client.?secret/i.test(read(file)));
    expect(files().length).toBeGreaterThanOrEqual(12);
    expect(found).toEqual([]);
  });

  it('names SAP or Joule only in counterpart and status text of the mapping entries (F-02 AC-22)', () => {
    const brand = /joule|\bsap\b/i;
    const allowed = (file: string, column: string): boolean =>
      file === 'closeworkspace-MappingEntries.csv' && (column === 'counterpart' || column === 'statusText');
    const found = files().flatMap((file) => {
      const { header, rows } = parseCsv(read(file));
      const inHeader = header.filter((name) => brand.test(name)).map((name) => `${file}: header ${name}`);
      const inValues = rows.flatMap((row) =>
        Object.entries(row)
          .filter(([column, value]) => brand.test(String(value)) && !allowed(file, column))
          .map(([column]) => `${file}: ${column}`),
      );
      return [...inHeader, ...inValues];
    });
    expect(files()).toContain('closeworkspace-MappingEntries.csv');
    expect(found).toEqual([]);
  });
});
