---
id: F-03
branch: feature/20261204_04_ports-and-adapters
parallel-safe: no
---

# Plan for F-03

## Approach

F-03 adds the integration layer of architecture 5.6 under the standards layout (standards 2, SRV-10): three type-only port contracts in `srv/ports/`, simulated adapters over the F-02 `sim` tables in `srv/adapters/sim/`, a bank adapter in `srv/adapters/bank/`, one binding that hands out the ports by mode, and the mock bank as its own small TypeScript process in `mock-bank/`. It follows the F-02 patterns: `cds.test(<root>)` once per test file on in-memory SQLite with the seed, amounts compared in integer cents with `cents()` from `test/helpers/seed.ts`, `readRows()` for table reads, Jest `testTimeout` 60000. No service definition, handler or UI changes; no policy, impact or model code; no AI SDK. Document numbers, idempotency and the number sequence live in the `sim` data itself, so that Reset (INT-10) resets them by resetting the data.

Findings that shape the plan (checked against the kit, `node_modules` and an in-memory probe, not assumed):

- The lint kit already covers `mock-bank/` without a change: `tsconfig.json` includes `mock-bank`; `npm run lint:es` lints `mock-bank`; the ESLint block `standards/srv` applies to `**/mock-bank/**/*.ts` (no `process.env`, explicit module boundary types, no AI SDK); `check-files` applies FILE-02 to `mock-bank/`; `run-tsc` and `run.mjs` list `mock-bank`. Consequence: the mock bank cannot use `process.env` or `console` either (see decision 2).
- No HTTP framework is needed. The mock bank has one GET route plus 400/404/405; Node's built-in `node:http` is enough. (`express` is already a direct dependency through CAP, but is not needed.) No new dependency.
- `@sap/cds` 10 ships a native-fetch remote client with built-in destination resolution (`libx/_runtime/remote/utils/fetchClient.js`, `destinationClient.js`); `@sap-cloud-sdk/*` is not installed and not needed. A `cds.requires.bankMock` entry of `kind: 'rest'` with `credentials.url` locally and `credentials.destination: 'BANK_MOCK'` in the `[production]` profile gives SRV-12 and BTP-08 in one place. `credentials.requestTimeout` (ms) is applied as `AbortSignal.timeout`, which gives the 5-second timeout of open question 2. `cds.connect.to(name, options)` with explicit options is not cached in `cds.services`, so a test can point a fresh binding at a fresh stand-in.
- The in-memory probe on the F-02 model shows: SQLite returns `Decimal(15, 2)` as a string (`"6480.00"`), a `where({ amount: '6480.00' })` matches, and `managed` sets `createdAt` at seed load time. Amounts therefore cross the ports as decimal strings, unchanged (R4).
- `check-files` requires kebab-case test file names without inner dots (`isKebab` on the name without `.test.ts`), so the test of `ledger.adapter.ts` is `ledger-adapter.test.ts`, not `ledger.adapter.test.ts`.
- Files in `srv/adapters/` must end in `.adapter.ts`, except `index.ts` (FILE-03, `check-files`). The binding is therefore `srv/adapters/index.ts`.
- Effect of the `sim` model change on the F-02 tests: none fails. `test/db/sim-schema.test.ts` checks entity names and service exposure only (still six `sim` entities, none exposed). `test/db/schema.test.ts` AC-7 checks that every `Decimal` has precision 15 and scale 2 (the new elements are `String`). `test/db/seed-data.test.ts` AC-22 allows elements without a CSV column and has no `sim-JournalEntries.csv`; AC-18 (no journal entry for 10/2026) still holds on the seed, and the posting tests run in their own `cds.test` database. `test/db/labels.test.ts` covers `closeworkspace` only. CDS-10 (`enumElements`) names none of the new elements; CDS-07 applies to Booleans only. The F-02 tests stay unchanged; task 11 re-runs them as evidence.

## Contract change

### `db/sim-schema.cds` (change to the F-02 `sim` model; open questions 5, 7, 8; decision 1)

```cds
entity OpenItems : cuid, managed {
  // ... F-02 elements unchanged ...
  isCleared              : Boolean default false;
  clearingDocument       : String(10);   // new: clearing document number, set by clearOpenItem
  clearingIdempotencyKey : String(80);   // new: key of the clearing call (R6)
}

entity JournalEntries : cuid, managed {
  // ... F-02 elements unchanged ...
  reference      : String(40);
  postedBy       : String(40);   // new: technical user of the posting agent (open question 7), length of Agents.technicalUser
  idempotencyKey : String(80);   // new: key of the posting call (R6), same on every line of a document, length of Proposals.idempotencyKey
}
```

No new entity, no seed file, no label, no service change, no change to `closeworkspace`.

Where the state lives (for INT-10 Reset):

| State | Stored in | Reset by INT-10 |
|---|---|---|
| Posting document number sequence per company code | Derived: highest `sim.JournalEntries.documentNumber` of the company code in range `0100000001`–`0199999999`, plus one; `0100000001` when none | Delete the `sim.JournalEntries` rows |
| Clearing document number sequence per company code | Derived: highest `sim.OpenItems.clearingDocument` of the company code, plus one; `1400000001` when none | Set `isCleared = false`, `clearingDocument = null`, `clearingIdempotencyKey = null` on `sim.OpenItems` |
| Posting idempotency key | `sim.JournalEntries.idempotencyKey` | Same as the posting sequence |
| Clearing idempotency key and clearing number | `sim.OpenItems.clearingIdempotencyKey`, `sim.OpenItems.clearingDocument` | Same as the clearing sequence |

A failed posting or clearing writes nothing, so it consumes no number (AC-21, AC-22). Posting and clearing calls of one process are serialised through one module-level promise chain in `ledger.adapter.ts` and each runs in one `cds.tx`, so two concurrent calls cannot read the same highest number (single instance, architecture 11).

### Ports (`srv/ports/`, types only: no class, no function body, no runtime value; SRV-10)

```ts
// srv/ports/closing-task.port.ts
export interface ClosingTask {
  id: string;                    // sim.ClosingTasks.ID
  companyCode: string;
  fiscalPeriod: string;          // 'MM/YYYY'
  seqNo: number;
  title: string;
  owner: string;
  ownerTeam: string;
  isOpen: boolean;
  predecessorId: string | null;  // id of another task of the same list, or null
}
export interface ClosingTaskPort {
  /** All tasks of the company code and period, ordered by seqNo; [] when there are none. */
  listClosingTasks(companyCode: string, fiscalPeriod: string): Promise<ClosingTask[]>;
}
```

```ts
// srv/ports/ledger.port.ts
/** Decimal amount as a string with '.' and two decimals, for example '48200.00'. Passed through unchanged (R4). */
export type Amount = string;
export type OpenItemAccountType = 'CUSTOMER' | 'SUPPLIER';   // values of closeworkspace.OpenItemAccountType

export interface Receipt {
  id: string;
  companyCode: string;
  fiscalPeriod: string;          // 'MM/YYYY'
  purchaseOrder: string;
  materialDocument: string;
  postingDate: string;           // 'YYYY-MM-DD'
  supplier: string;
  supplierName: string;
  description: string;
  glAccount: string;
  offsetAccount: string;
  amount: Amount;
  currency: string;
  createdAt: string;             // ISO timestamp; what `since` compares against (open question 4)
}
export interface AccrualHistoryEntry {
  companyCode: string;
  fiscalPeriod: string;
  supplier: string;
  amount: Amount;
  currency: string;
}                                // raw monthly amounts, no average (R13)
export interface OpenItem {
  id: string;
  companyCode: string;
  fiscalPeriod: string;
  documentNumber: string;
  postingDate: string;
  dueDate: string;
  accountType: OpenItemAccountType;
  businessPartner: string;
  businessPartnerName: string;
  partnerCompanyCode: string | null;
  reference: string;
  glAccount: string;
  amount: Amount;
  currency: string;
}
export interface OpenItemFilter {
  businessPartner?: string;
  amount?: Amount;
  reference?: string;
}                                // each given field is an equality condition; all given fields must hold
export interface JournalEntryLine {
  glAccount: string;
  debit: Amount;                 // '0.00' on a credit line
  credit: Amount;                // '0.00' on a debit line
}
export interface JournalEntry {
  companyCode: string;
  fiscalPeriod: string;
  postingDate: string;           // 'YYYY-MM-DD'
  reference: string;
  currency: string;
  postedBy: string;              // technical user of the agent, for example 'AGENT_ACCR_01' (R9, INT-08)
  idempotencyKey: string;        // created and stored by the caller (F-04) before the call (R6)
  lines: JournalEntryLine[];
}
export interface ClearingRequest {
  companyCode: string;
  documentNumber: string;        // the open item to clear
  bankReference: string;         // the bank line it is cleared against, for example 'TRF-77310'
  clearedBy: string;             // technical user, for example 'AGENT_AR_01'; passed through for the live adapter (F-09), not stored in simulated mode
  idempotencyKey: string;
}
export interface LedgerPort {
  /** Receipts of the company code and period; with `since`, only those with createdAt > since. */
  listUninvoicedReceipts(companyCode: string, fiscalPeriod: string, since?: string): Promise<Receipt[]>;
  /** Entries of the `months` calendar months immediately before `beforePeriod`, ascending by period. */
  listAccrualHistory(companyCode: string, supplier: string, beforePeriod: string, months: number): Promise<AccrualHistoryEntry[]>;
  /** Uncleared items of the period in either company code whose partnerCompanyCode is the other one; ordered by companyCode, documentNumber. */
  listIntercompanyItems(companyCode: string, partnerCompanyCode: string, fiscalPeriod: string): Promise<OpenItem[]>;
  /** Uncleared items of the company code and account type, any period, matching the filter; ordered by documentNumber. */
  listOpenItems(companyCode: string, accountType: OpenItemAccountType, filter: OpenItemFilter): Promise<OpenItem[]>;
  /** Posts a balanced entry and returns its document number; a known key returns the stored number and writes nothing. */
  postJournalEntry(entry: JournalEntry): Promise<string>;
  /** Flags the open item cleared and returns the clearing document number; a known key returns the stored number and changes nothing. No journal line. */
  clearOpenItem(request: ClearingRequest): Promise<string>;
}
```

```ts
// srv/ports/bank.port.ts
import type { Amount } from './ledger.port';
export interface BankLine {
  id: string;
  companyCode: string;
  houseBank: string;
  valueDate: string;             // 'YYYY-MM-DD'
  businessPartner: string;
  payerName: string;
  reference: string;
  amount: Amount;
  currency: string;
  createdAt: string;             // ISO timestamp
}
export interface BankPort {
  /** Statement lines of the company code; with `since`, only those with createdAt > since. */
  listBankLines(companyCode: string, since?: string): Promise<BankLine[]>;
}
```

No `ModelPort`, no `index.ts` in `srv/ports/`.

### Failure contract (R7, all adapters)

Every failure rejects with an `Error` whose message starts with the port name and a colon, followed by the cause in plain language: `LedgerPort: the entry is not balanced: debits 25000.00, credits 24000.00`, `LedgerPort: open item 9000000931 in company code 1010 is already cleared`, `BankPort: the bank service did not answer within 5 seconds`. A read never resolves with an empty or partial result after an error. The bank adapter writes exactly one `cds.log('bank-adapter')` error entry per failed call. Messages are developer-facing English; the user-facing activity text with an i18n key belongs to F-05 and INT-10.

Validation before any write: `postJournalEntry` fails when `lines` is empty, an amount is not `^\d+\.\d{2}$`, or the sum of debits differs from the sum of credits (compared in integer cents). `clearOpenItem` fails when no open item with that company code and document number exists, or it is already cleared. The idempotency key is checked first: a known key returns its stored number without any further check or write.

### Binding (`srv/adapters/index.ts`)

```ts
export type PortMode = 'SIMULATED' | 'LIVE';   // values of closeworkspace.RunMode
export interface Ports {
  closingTasks: ClosingTaskPort;
  ledger: LedgerPort;
  bank: BankPort;
}
export function bindPorts(mode: PortMode): Ports;
```

`SIMULATED` returns `new SimClosingTaskAdapter()`, `new SimLedgerAdapter()`, `new BankAdapter()`. `LIVE` throws `Error('Live mode is not available: no live adapters are installed. Run the demo in simulated mode.')` and constructs nothing (open question 3). Callers import only `bindPorts` and the port types (AD-05).

### Adapters

| File | Class | Implements | Reads and writes |
|---|---|---|---|
| `srv/adapters/sim/closing-task.adapter.ts` | `SimClosingTaskAdapter` | `ClosingTaskPort` | `sim.ClosingTasks` (read) |
| `srv/adapters/sim/ledger.adapter.ts` | `SimLedgerAdapter` | `LedgerPort` | `sim.Receipts`, `sim.AccrualHistoryEntries`, `sim.OpenItems` (read; clearing updates `isCleared`, `clearingDocument`, `clearingIdempotencyKey`), `sim.JournalEntries` (insert) |
| `srv/adapters/bank/bank.adapter.ts` | `BankAdapter` | `BankPort` | HTTP GET on the mock bank through `cds.connect.to('bankMock', cds.env.requires.bankMock)`, connected lazily once per instance |

Adapters import ports (types) and `@sap/cds` only; database access with `cds.ql` and `cds.tx`; no `process.env`, no `console`, no clock other than the `managed` aspect. `since` is normalised with `new Date(since).toISOString()` before the comparison with `createdAt`; a malformed `since` fails. The bank adapter validates the whole answer before mapping: HTTP status 2xx, body is an array, every line has all ten string fields of `BankLine`, `amount` matches `^-?\d+\.\d{2}$`, `valueDate` matches `^\d{4}-\d{2}-\d{2}$`, `companyCode` equals the requested one. One invalid line fails the whole call (AC-24). Whether the REST call is `remote.send({ method: 'GET', path })` or `remote.get(path)` is confirmed with the `cds` MCP server.

### Configuration (`package.json`, section `cds`)

```json
"cds": {
  "requires": {
    "bankMock": {
      "kind": "rest",
      "credentials": { "url": "http://localhost:4005", "requestTimeout": 5000 },
      "[production]": { "credentials": { "destination": "BANK_MOCK", "requestTimeout": 5000 } }
    }
  }
}
```

Plus the script `"bank": "tsx mock-bank/main.ts"` (`tsx` is an existing devDependency). The BTP module `closeworkspace-bank-mock`, the destination `BANK_MOCK` and its authentication are F-08.

### Mock bank (`mock-bank/`, own process, no database binding, no authentication locally)

| File | Exports |
|---|---|
| `mock-bank/statement-lines.ts` | `StatementLine` (the ten fields of `BankLine`, element names of `sim.BankLines`), `loadStatementLines(file: string, loadedAt: string): StatementLine[]` (parses the `;` CSV, keeps `amount` as the string of the file, sets `createdAt = loadedAt`), `selectStatementLines(lines, companyCode: string, since?: string): StatementLine[]` |
| `mock-bank/server.ts` | `startMockBank(options: { port: number; dataFile?: string }): Promise<MockBank>`; `MockBank { url: string; close(): Promise<void> }`. `port: 0` takes a free port (tests). `dataFile` defaults to `<repo>/db/data/sim-BankLines.csv`, resolved from `__dirname`. Loads the lines once at start (`loadedAt` = start time); `url` is `http://127.0.0.1:<port>`. |
| `mock-bank/main.ts` | Entry of `npm run bank`: port from the command-line argument `--port <n>`, default `4005`; logs one start line. |

HTTP interface (open question 2):

| Request | Answer |
|---|---|
| `GET /statement-lines?companyCode=<cc>` | `200`, `Content-Type: application/json`, array of `StatementLine` of that company code (`[]` when none) |
| `GET /statement-lines?companyCode=<cc>&since=<ISO timestamp>` | `200`, only lines with `createdAt > since` |
| `GET /statement-lines` without `companyCode` | `400`, `{ "error": "companyCode is required" }` |
| `since` not an ISO 8601 date-time (`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$` and a valid date) | `400`, `{ "error": "since must be an ISO 8601 timestamp" }` |
| Any other method on `/statement-lines` | `405`, header `Allow: GET` |
| Any other path | `404` |

Body of AC-25: `[{"ID":"000000f0-0000-4000-8000-000000000001","companyCode":"1010","houseBank":"DEMO1","valueDate":"2026-10-02","businessPartner":"DC03","payerName":"Demo Customer 03","reference":"TRF-77310","amount":"6480.00","currency":"EUR","createdAt":"<start time>"}]`. The mock bank uses `ID` (the element name of `sim.BankLines`); the bank adapter maps it to `id`. Logging per decision 2.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | test-author | Contract and binding tests of "Tests to write first" (AC-3, AC-5, AC-6). Fail now: no `srv/ports/`, no `srv/adapters/`. | `test/ports/ports.test.ts`, `test/adapters/index.test.ts` | AC-2, AC-3, AC-5, AC-6 |
| 2 | test-author | Simulated read tests (AC-7 to AC-14, AC-16) through `bindPorts('SIMULATED')` on `cds.test`. | `test/adapters/sim/closing-task-adapter.test.ts`, `test/adapters/sim/ledger-adapter.test.ts` (describe block "reads") | AC-2, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-16 |
| 3 | test-author | Simulated posting and clearing tests (AC-17 to AC-22), in their own `cds.test` database. | `test/adapters/sim/ledger-posting-adapter.test.ts` | AC-2, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22 |
| 4 | test-author | Mock bank and bank adapter tests (AC-15, AC-23 to AC-26, the automatable part of AC-27 and AC-28), and one helper that starts a local HTTP stand-in on `127.0.0.1` port 0 with a given handler and stops it. | `test/mock-bank/server.test.ts`, `test/adapters/bank/bank-adapter.test.ts`, `test/helpers/http-stand-in.ts` | AC-2, AC-15, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28 |
| 5 | backend-developer | Contract: the three port files exactly as in "Contract change"; the `sim` model change (four new elements). Check with `npx cds compile db --to csn` and `npm run lint:types`. | `srv/ports/closing-task.port.ts`, `srv/ports/ledger.port.ts`, `srv/ports/bank.port.ts`, `db/sim-schema.cds` | AC-3, AC-17, AC-20 |
| 6 | backend-developer | Simulated closing task adapter and the read operations of the simulated ledger adapter; the binding with `SIMULATED` and the failing `LIVE` (the bank adapter may be a stub that task 9 replaces). | `srv/adapters/sim/closing-task.adapter.ts`, `srv/adapters/sim/ledger.adapter.ts`, `srv/adapters/index.ts` | AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-16 |
| 7 | backend-developer | `postJournalEntry` and `clearOpenItem` in the simulated ledger adapter: validation, idempotency lookup, sequential numbers derived from the data, one `cds.tx` per call, serialised writes. | `srv/adapters/sim/ledger.adapter.ts` | AC-17, AC-18, AC-19, AC-20, AC-21, AC-22 |
| 8 | backend-developer | Mock bank: CSV load, selection, `node:http` server with the interface table, entry with `--port`, logging per decision 2; script `bank` in `package.json`. | `mock-bank/statement-lines.ts`, `mock-bank/server.ts`, `mock-bank/main.ts`, `package.json` (script) | AC-25, AC-26, AC-28 |
| 9 | backend-developer | Bank adapter over the `bankMock` remote service with the 5-second timeout, whole-answer validation and one log entry per failure; `cds.requires.bankMock` in `package.json`; binding returns it. | `srv/adapters/bank/bank.adapter.ts`, `srv/adapters/index.ts`, `package.json` (`cds` section) | AC-5, AC-15, AC-23, AC-24 |
| 10 | backend-developer | Local run: `npx cds watch` and `npm run bank` side by side; open `http://localhost:4005/statement-lines?companyCode=1010`; read the mock bank log and the response for SAP, Joule, e-mail or credential. Record output. | `docs/work/F-03/verification.md` | AC-28 |
| 11 | backend-developer | Gates and evidence: `npm run lint`, `npm test` (F-01 and F-02 tests included), `git diff main --stat -- tools/lint`, the two greps of AC-4, `git grep -n -E "https?://" -- test`, `git log main..HEAD --format=%s`, branch name. Fix causes, never suppress. | `docs/work/F-03/verification.md` | AC-1, AC-2, AC-4, AC-27, AC-29 |
| 12 | backend-developer | Set the F-03 row in `docs/work/STATUS.md` to `Done` after verification passes, table format unchanged. | `docs/work/STATUS.md` | AC-29 |

Order: 1 to 4 first and in parallel (tests first; they share no file). Then 5. Then 6 and 8 may run in parallel (no shared file; 8 touches only `package.json` `scripts`, 9 the `cds` section, so 8 before 9). Then 7 (after 6, same file), 9 (after 6 and 8), 10, 11, 12. Commits per coherent step, for example `test(adapters): add failing tests for the f-03 ports`, `feat(db): record poster and idempotency keys in the sim ledger`, `feat(adapters): add the ports and simulated adapters`, `feat(mock-bank): serve the bank statement lines`, `feat(adapters): read bank lines from the mock bank`. No UI task.

## Tests to write first

Every test name carries `(F-03 AC-n)`; the tests of AC-21 to AC-24 also `R7`, of AC-18 and AC-20 also `R6`; where it fits also `R4` (AC-9, AC-12, AC-15, AC-17), `R13` (AC-11), `R10` (AC-14). Amounts compared with `cents()` or as the exact decimal string, never as floats. Ports are obtained with `bindPorts('SIMULATED')` from `srv/adapters/index.ts`. Database tests use `cds.test(ROOT)` once per file; HTTP only to `127.0.0.1` on a port the test opened (port 0), stopped in `afterAll` (TEST-04).

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-3 | `test/ports/ports.test.ts` | `srv/ports/` holds exactly `bank.port.ts`, `closing-task.port.ts`, `ledger.port.ts`. Parsed with the TypeScript compiler API, each file has no `ClassDeclaration`, `FunctionDeclaration`, `VariableStatement`, `EnumDeclaration` or method body; it exports an interface `ClosingTaskPort` with member `listClosingTasks`, `LedgerPort` with exactly the six operations of the Scope table, `BankPort` with `listBankLines`. No file in `srv/` declares `ModelPort`. |
| AC-5 | `test/adapters/index.test.ts` | `bindPorts('SIMULATED')` returns `closingTasks`, `ledger`, `bank` that are instances of `SimClosingTaskAdapter`, `SimLedgerAdapter`, `BankAdapter`. |
| AC-6 | `test/adapters/index.test.ts` | `bindPorts('LIVE')` throws an error whose message contains "Live mode is not available"; no port object is returned. |
| AC-7 | `test/adapters/sim/closing-task-adapter.test.ts` | `listClosingTasks('1010', '10/2026')` returns 42 tasks, `seqNo` 1 to 42 each once, 5 with `isOpen`, every `owner` and `ownerTeam` non-empty; seq 39 "Confirm inventory valuation", team Inventory Accounting, open, its `predecessorId` is the id of seq 38 "Post goods-in-transit adjustments", team Logistics Accounting, open. |
| AC-8 | `test/adapters/sim/closing-task-adapter.test.ts` | `('1710', '10/2026')` and `('1010', '11/2026')` each resolve to `[]`. |
| AC-9, R4 | `test/adapters/sim/ledger-adapter.test.ts` | Without `since`: 8 receipts, all `EUR`, amounts as the set `25000.00`, `4800.00`, `7350.00`, `9900.00`, `12750.00`, `3260.00`, `18600.00`, `48200.00` (exact strings); the `48200.00` receipt has supplier `DS08`, purchase order `4500001008`, material document `5000002008`, posting date `2026-10-09`, accounts `51000000` and `21900000`, each value equal to the seed CSV row. |
| AC-10 | `test/adapters/sim/ledger-adapter.test.ts` | `since` = an ISO timestamp taken after `cds.test` loaded the seed (the test waits until the clock has passed it); first call `[]`; after `INSERT` of one `sim.Receipts` row 12,400.00 EUR, 1010, 10/2026 (stand-in for INT-13), the call with `since` returns exactly that row, the call without `since` returns 9. |
| AC-11, R13 | `test/adapters/sim/ledger-adapter.test.ts` | `listAccrualHistory('1010', 'DS08', '10/2026', 3)` returns exactly 3 entries, periods `07/2026`, `08/2026`, `09/2026` in that order, amounts `15300.00`, `16100.00`, `16900.00`; each entry has exactly the keys of `AccrualHistoryEntry` (no average or other computed key). |
| AC-12, R4 | `test/adapters/sim/ledger-adapter.test.ts` | `listIntercompanyItems('1010', '1710', '10/2026')` returns exactly 3 items with document numbers `9000001001` (1010, `CUSTOMER`, `8400.00`, `IC-2026-1001`), `5100001001` (1710, `SUPPLIER`, `8400.00`, `IC-2026-1001`), `9000001002` (1010, `CUSTOMER`, `3150.00`, `IC-2026-1002`); each item has exactly the keys of `OpenItem` (no difference). |
| AC-13 | `test/adapters/sim/ledger-adapter.test.ts` | `listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' })` returns exactly `9000000931` (`6480.00`, `INV-90031`, `09/2026`) and `9000001032` (`2210.00`). |
| AC-14, R10 | `test/adapters/sim/ledger-adapter.test.ts` | `{ businessPartner: 'DC03', amount: '6480.00' }` returns exactly `9000000931`; `{ amount: '6480.00', reference: 'TRF-77310' }` returns `[]`. |
| AC-16 | `test/adapters/sim/ledger-adapter.test.ts`, `closing-task-adapter.test.ts` | A snapshot (all rows, all columns) of the six `sim` tables taken before the read calls of AC-7 to AC-14 equals the snapshot after them (run before the AC-10 insert, or excluding the inserted row). |
| AC-17, R4 | `test/adapters/sim/ledger-posting-adapter.test.ts` | Posting 1010, `10/2026`, `2026-10-31`, reference `4500001001`, key K1, `postedBy` `AGENT_ACCR_01`, lines debit `51000000` `25000.00` / credit `21900000` `25000.00`, EUR, returns `0100000001`; `sim.JournalEntries` has exactly 2 rows with that number, sums of debits and credits each 2,500,000 cents, accounts, date, reference as given, `postedBy` `AGENT_ACCR_01` on both, `idempotencyKey` K1 on both. |
| AC-18, R6 | `test/adapters/sim/ledger-posting-adapter.test.ts` | Posting again with K1 returns `0100000001`; still exactly 2 rows with that number and 2 rows in total. |
| AC-19 | `test/adapters/sim/ledger-posting-adapter.test.ts` | Posting a second entry with K2 returns `0100000002`. After deleting the `sim.JournalEntries` rows (the reset INT-10 will do; the sequence lives in the data), the same two calls return `0100000001` and `0100000002` again. |
| AC-20, R6 | `test/adapters/sim/ledger-posting-adapter.test.ts` | `clearOpenItem` for 1010 `9000000931`, bank reference `TRF-77310`, K3, `AGENT_AR_01` returns `1400000001`; the repeated call with K3 returns `1400000001` and the `sim.OpenItems` snapshot is unchanged; `listOpenItems('1010', 'CUSTOMER', { businessPartner: 'DC03' })` returns only `9000001032` `2210.00`; the `sim.JournalEntries` row count is the same as before the clearing. |
| AC-21, R7 | `test/adapters/sim/ledger-posting-adapter.test.ts` | An entry with debit `25000.00` and credit `24000.00`, and an entry with `lines: []`, each reject with a message starting `LedgerPort:`; no row is added; the next valid posting of the same company code gets the number that follows the last successful one. |
| AC-22, R7 | `test/adapters/sim/ledger-posting-adapter.test.ts` | `clearOpenItem` with a new key on the already cleared `9000000931`, and on document number `9999999999`, each reject with a message starting `LedgerPort:` that names the document number; the `sim.OpenItems` snapshot is unchanged. |
| AC-15, R4 | `test/adapters/bank/bank-adapter.test.ts` | With the mock bank started by the test (`startMockBank({ port: 0 })`) and `cds.env.requires.bankMock.credentials.url` set to its `url` before `bindPorts`: `listBankLines('1010')` returns exactly one line, `DC03`, "Demo Customer 03", `TRF-77310`, `6480.00`, `EUR`, `2026-10-02`, `DEMO1`; `listBankLines('1710')` returns `[]`. |
| AC-23, R7 | `test/adapters/bank/bank-adapter.test.ts` | URL set to `127.0.0.1` on a port the test opened and closed again: the call rejects with a message starting `BankPort:` within 5 seconds; the spy on `cds.log('bank-adapter').error` was called exactly once. A second case: a stand-in that accepts the request and never answers makes the call reject after 4.5 to 6 seconds (proves the 5-second timeout). |
| AC-24, R7 | `test/adapters/bank/bank-adapter.test.ts` | A stand-in answering `500`, and one answering `200` with two lines of which one has no `amount`: both calls reject with `BankPort:`; neither resolves with the valid line. |
| AC-25 | `test/mock-bank/server.test.ts` | `GET /statement-lines?companyCode=1010` on the started mock bank: status 200, content type JSON, an array of one line equal to the AC-15 values with `amount` the string `"6480.00"`, and every key of the line is an element of `sim.BankLines` (read from `cds.load` of `db`). |
| AC-26 | `test/mock-bank/server.test.ts` | In order: `companyCode=1710` → 200 `[]`; `companyCode=1010&since=<now after start>` → 200 `[]`; no `companyCode` → 400; `since=yesterday` → 400; `POST /statement-lines` → 405; `GET /unknown` → 404. |
| AC-27 | `test/mock-bank/server.test.ts`, `test/adapters/bank/bank-adapter.test.ts` | Every server the test starts is on `127.0.0.1` and is closed in `afterAll` (the test asserts `close()` resolves). The grep part is a command (task 11). |
| AC-28, R8 | `test/mock-bank/server.test.ts` | The response body of AC-25 and the lines written by the mock bank logger during the test contain no match for `/\bsap\b|joule/i`, no `@`, no `password` or `secret`. The start of `cds watch` and `npm run bank` is a command (task 10). |

AC-1, AC-4, AC-29 are commands (task 11). R1, R2, R3, R5, R9, R11, R12 have no behaviour in this item (spec, "Rules that apply").

## UI elements (UI work only)

None. F-03 creates no screen; FD-01 to FD-18 do not apply (spec).

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | The spec names one `sim` model change (the poster element). Idempotency at the port (answer 5) and the clearing number (answer 8) need storage too, and the number sequence must be resettable by INT-10. | (a) Four elements on existing entities: `JournalEntries.postedBy`, `JournalEntries.idempotencyKey`, `OpenItems.clearingDocument`, `OpenItems.clearingIdempotencyKey`; the sequences are derived from the highest stored number, so Reset of the data resets them; no new entity. (b) Only `postedBy`, plus two new entities `sim.IdempotencyKeys` (key, operation, document number) and `sim.NumberRanges` (company code, range, last number), which INT-10 must also reset. Recommended: (a), the smaller change. | (a) Elements on the existing tables, sequences derived from stored numbers. (user, 2026-12-04) |
| 2 | The ESLint rules that apply to `mock-bank/` forbid `process.env` and `console` (no kit change needed), so the mock bank needs a logger. It stands in for a non-SAP system (architecture 1, 5.6). | (a) Import `@sap/cds` only for `cds.log('mock-bank')` (existing dependency, SRV-15 style, same log format as the service; the F-08 module then ships `@sap/cds`); port from `--port`. (b) No CAP import: log through `process.stdout.write`; port from `--port`. Recommended: (a), one logging rule for all server code. | (a) `cds.log('mock-bank')` through `@sap/cds`, port from `--port`. (user, 2026-12-04) |

No new dependency (`node:http` for the mock bank; the CAP built-in remote client for the bank adapter; `tsx` already a devDependency). No change to the lint kit. No deviation.

## Verification

Commands that prove the work: `npx jest test/ports test/adapters test/mock-bank`, `npx jest test/db` (F-02 tests unchanged), `npm test`, `npm run lint`, `npx cds compile db --to csn`, `npx cds watch` with `npm run bank` and `http://localhost:4005/statement-lines?companyCode=1010`, `git diff main --stat -- tools/lint`, `git grep -n -E "@sap-ai-sdk|langchain|langgraph" -- srv mock-bank`, `git grep -n -E "process\.env|console\." -- srv`, `git grep -n -E "https?://" -- test`, `git grep -n -i -E "\bsap\b|joule|@[a-z0-9-]+\.[a-z]|password|secret" -- db/data/sim-BankLines.csv` (the data the mock bank serves; its source imports `@sap/cds` under decision 2a), `git log main..HEAD --format=%s`.

## Tests written

Written 2026-12-04 by test-author (tasks 1 to 4). Run: `npx jest test/ports test/adapters test/mock-bank`. Current result for every test below: **fails**. `test/ports/ports.test.ts` fails with `ENOENT ... srv\ports`; every other suite fails to compile with `TS2307 Cannot find module` for `srv/adapters/index`, `srv/adapters/sim/*.adapter`, `srv/adapters/bank/bank.adapter`, `srv/ports/*.port` or `mock-bank/server` (the TS7006 implicit-any errors in the ledger suites follow from the unresolved port types and disappear with them). Exception: the guard "declares no ModelPort anywhere in srv yet" passes now and must keep passing. `npm run lint:es`, `lint:format` and `lint:files` pass on these files.

New helpers: `test/helpers/http-stand-in.ts` (`startStandIn`, `unusedLocalUrl`, `answerJson`; 127.0.0.1, port 0) and `test/helpers/sim-snapshot.ts` (`simSnapshot`, all rows of the six `sim` tables, for AC-16, AC-20, AC-22).

| File | Test | Criterion | Result |
|---|---|---|---|
| test/ports/ports.test.ts | holds exactly the three port files bank, closing-task and ledger | AC-3 | fails |
| test/ports/ports.test.ts | contains only type declarations and type-only imports | AC-3, SRV-10 | fails |
| test/ports/ports.test.ts | contains no class, function, variable, enum or method body | AC-3, SRV-10 | fails |
| test/ports/ports.test.ts | exports ClosingTaskPort with listClosingTasks(companyCode, fiscalPeriod) | AC-3 | fails |
| test/ports/ports.test.ts | exports LedgerPort with exactly the six read and post operations of the scope table | AC-3 | fails |
| test/ports/ports.test.ts | exports BankPort with listBankLines(companyCode, since?) | AC-3 | fails |
| test/ports/ports.test.ts | declares no ModelPort anywhere in srv yet | AC-3 | passes (guard) |
| test/adapters/index.test.ts | binds the simulated closing task adapter in mode SIMULATED | AC-5 | fails |
| test/adapters/index.test.ts | binds the simulated ledger adapter in mode SIMULATED | AC-5 | fails |
| test/adapters/index.test.ts | binds the bank adapter in mode SIMULATED | AC-5 | fails |
| test/adapters/index.test.ts | exposes every port operation to a caller that names no adapter | AC-5, AD-05 | fails |
| test/adapters/index.test.ts | fails in mode LIVE with a plain-language error that live mode is not available | AC-6 | fails |
| test/adapters/index.test.ts | returns no port object under the label LIVE | AC-6 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | lists 42 closing tasks for 1010 in 10/2026 | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | numbers the tasks 1 to 42, each sequence once | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | flags exactly 5 tasks as open | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | gives every task an owner and an owner team | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | returns "Confirm inventory valuation" as open task 39 of Inventory Accounting | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | names open task 38 "Post goods-in-transit adjustments" of Logistics Accounting as predecessor of task 39 | AC-7 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | returns an empty list for company code 1710 | AC-8 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | returns an empty list for period 11/2026 | AC-8 | fails |
| test/adapters/sim/closing-task-adapter.test.ts | changes no row of the sim tables while reading | AC-16 | fails |
| test/adapters/sim/ledger-adapter.test.ts | lists 8 receipts for 1010 in 10/2026 | AC-9 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns every receipt in EUR | AC-9 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns the eight seeded amounts as exact decimal strings | AC-9, R4 | fails |
| test/adapters/sim/ledger-adapter.test.ts | passes the 48,200.00 receipt of DS08 through unchanged from the seed | AC-9, R4 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns the three months before 10/2026 for DS08 in ascending order with the raw amounts | AC-11, R13 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns no average or other computed figure | AC-11, R13 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns the three uncleared intercompany items of 1010 and 1710 with the seeded values | AC-12, R4 | fails |
| test/adapters/sim/ledger-adapter.test.ts | computes no difference: every item carries only the open item elements | AC-12 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns both uncleared customer items of DC03, including the one of 09/2026 | AC-13 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns item 9000000931 with reference INV-90031 of period 09/2026 in EUR | AC-13 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns exactly one candidate for DC03 and 6,480.00 | AC-14, R10 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns no item for amount 6,480.00 and the bank reference TRF-77310 | AC-14, R10 | fails |
| test/adapters/sim/ledger-adapter.test.ts | changes no row of the sim tables while reading | AC-16 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns no receipt created after a timestamp taken after the seed was loaded | AC-10 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns exactly the receipt of 12,400.00 EUR inserted after since | AC-10 | fails |
| test/adapters/sim/ledger-adapter.test.ts | returns 9 receipts without since after the insert | AC-10 | fails |
| test/adapters/sim/ledger-adapter.test.ts | fails on a malformed since instead of returning a result | AC-10, R7 (plan: "a malformed since fails") | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | starts from no journal entry for 10/2026 | AC-17 (precondition) | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns document number 0100000001 for the first posting of 1010 | AC-17, R4 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | writes exactly two lines under 0100000001 with debits and credits of 25,000.00 each | AC-17, R4 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | keeps accounts, company code, period, date, reference and currency unchanged | AC-17, R4 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | records the agent AGENT_ACCR_01 as poster on both lines | AC-17, R9 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | stores the idempotency key K1 on both lines | AC-17, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns the stored number 0100000001 when K1 is posted again | AC-18, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | writes no line when K1 is posted again | AC-18, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns 0100000002 for a second entry with key K2 | AC-19 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns the same numbers for the same calls after the journal is reset | AC-19 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | rejects an entry whose debits 25,000.00 differ from its credits 24,000.00 | AC-21, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | rejects an entry without lines | AC-21, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | consumes no document number for a rejected entry: the next posting gets 0100000003 | AC-21, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | numbers postings per company code: the first posting of 1710 gets 0100000001 | AC-19 (open question 6, second company code) | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns clearing document number 1400000001 for item 9000000931 against TRF-77310 | AC-20, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | returns the stored number 1400000001 when K3 is repeated | AC-20, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | changes no open item when K3 is repeated | AC-20, R6 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | lists only 9000001032 of 2,210.00 for DC03 after the clearing | AC-20 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | writes no journal line for a clearing | AC-20 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | rejects clearing the already cleared item 9000000931 with a new key and names it | AC-22, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | rejects clearing the unknown document number 9999999999 and names it | AC-22, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | consumes no clearing number for a rejected clearing: the next clearing of 1010 gets 1400000002 | AC-22, R7 | fails |
| test/adapters/sim/ledger-posting-adapter.test.ts | numbers clearings per company code: the first clearing of 1710 gets 1400000001 | AC-20 (open question 6, second company code) | fails |
| test/mock-bank/server.test.ts | listens on 127.0.0.1 only | AC-27, TEST-04 | fails |
| test/mock-bank/server.test.ts | answers GET /statement-lines?companyCode=1010 with 200 and JSON | AC-25 | fails |
| test/mock-bank/server.test.ts | serves the one seeded line of 1010 with amount "6480.00" as a string | AC-25, R4 | fails |
| test/mock-bank/server.test.ts | names every element of the line as sim.BankLines does | AC-25 | fails |
| test/mock-bank/server.test.ts | answers companyCode=1710 with 200 and [] | AC-26 | fails |
| test/mock-bank/server.test.ts | answers a since after the start with 200 and [] | AC-26 | fails |
| test/mock-bank/server.test.ts | answers a request without companyCode with 400 | AC-26 | fails |
| test/mock-bank/server.test.ts | answers since=yesterday with 400 | AC-26 | fails |
| test/mock-bank/server.test.ts | answers POST /statement-lines with 405 and Allow: GET | AC-26 | fails |
| test/mock-bank/server.test.ts | answers GET /unknown with 404 | AC-26 | fails |
| test/mock-bank/server.test.ts | serves no SAP or Joule identity, e-mail address or credential | AC-28, R8 | fails |
| test/mock-bank/server.test.ts | logs no SAP or Joule identity, e-mail address or credential | AC-28, R8 | fails |
| test/mock-bank/server.test.ts | stops when closed | AC-27, TEST-04 | fails |
| test/adapters/bank/bank-adapter.test.ts | reads exactly the one seeded line of 1010 with all values unchanged | AC-15, R4 | fails |
| test/adapters/bank/bank-adapter.test.ts | returns an empty list for company code 1710 | AC-15 | fails |
| test/adapters/bank/bank-adapter.test.ts | runs the mock bank on 127.0.0.1 and stops it | AC-27, TEST-04 | fails |
| test/adapters/bank/bank-adapter.test.ts | fails within 5 seconds when nothing listens at the address | AC-23, R7 | fails |
| test/adapters/bank/bank-adapter.test.ts | writes exactly one log entry through cds.log when nothing listens | AC-23, R7 | fails |
| test/adapters/bank/bank-adapter.test.ts | gives up after the 5-second timeout when the service never answers | AC-23, R7 | fails |
| test/adapters/bank/bank-adapter.test.ts | fails on an answer with status 500 | AC-24, R7 | fails |
| test/adapters/bank/bank-adapter.test.ts | fails on a 200 answer in which one line has no amount, returning no partial data | AC-24, R7 | fails |

Every test name ends with `(F-03 AC-n[, rule])` as listed in the Criterion column.

Notes for the implementer:

- The bank adapter tests set `cds.env.requires.bankMock.credentials.url` before `bindPorts('SIMULATED')`; they need `cds.requires.bankMock.credentials` to exist (task 9) and the adapter to read the URL when it connects, not at module load. The log spy is on `cds.log('bank-adapter').error`; the mock bank log capture spies on the methods of `cds.log('mock-bank')`.
- The posting tests share one `cds.test` database and run in file order: K1, K1 again, K2, delete `sim.JournalEntries`, K1, K2, two rejected entries, K4 (expects `0100000003`), 1710 (expects `0100000001`); then clearings K3, K3, K3, rejected K5 and K6, K7 on `9000001032` (expects `1400000002`), K8 on 1710 `5100001001` (expects `1400000001`).

Manual or command (not in Jest): AC-1, AC-4, AC-29 and the grep part of AC-27 (task 11); the `npx cds watch` plus `npm run bank` start of AC-28 (task 10); the "`npm run lint:es` passes the SRV-10 boundary rules" part of AC-3 (task 11).
