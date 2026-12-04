---
id: F-03
verdict: PASS
verified-against: feature/20261204_04_ports-and-adapters at 05b382a, compared with main
date: 2026-12-04
---

# Verification of F-03

Independent verification by spec-verifier. Every command below was re-run on the committed branch (working tree clean). Runtime: Node.js v24, `@sap/cds` 10.2.2. Test names are quoted without the describe prefix; all are in the run `npx jest test/ports test/adapters test/mock-bank`: `Test Suites: 7 passed, 7 total`, `Tests: 83 passed, 83 total`.

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | Met | `npm run lint`: exit 0; summary `pass es`, `pass format`, `pass types`, `pass cds`, `pass files`, `pass fiori`, `pass i18n`, `pass btp`, `pass ui5`. `git diff main --stat -- tools/lint`: no output. `git diff main -- srv mock-bank test db package.json \| grep -E "eslint-disable\|@ts-ignore\|@ts-expect-error\|prettier-ignore"`: no output. |
| AC-2 | Met | `npm test`: `Test Suites: 14 passed, 14 total`, `Tests: 196 passed, 196 total`, exit 0 (includes F-01 and F-02 suites). All 83 F-03 test names end in `(F-03 AC-n[, ...])`; AC-21 to AC-24 tests carry `R7`, AC-18 and AC-20 tests carry `R6` (list from `--json` run, see below). |
| AC-3 | Met | `test/ports/ports.test.ts`: "holds exactly the three port files bank, closing-task and ledger (F-03 AC-3)", "contains only type declarations and type-only imports (F-03 AC-3, SRV-10)", "contains no class, function, variable, enum or method body (F-03 AC-3, SRV-10)", "exports ClosingTaskPort with listClosingTasks(...)", "exports LedgerPort with exactly the six read and post operations of the scope table", "exports BankPort with listBankLines(companyCode, since?)", "declares no ModelPort anywhere in srv yet" all pass. `npm run lint` step `es` passes (SRV-10 boundary rules). Files: `srv/ports/bank.port.ts`, `closing-task.port.ts`, `ledger.port.ts`. |
| AC-4 | Met | Re-run on the commit: `git grep -n -E "@sap-ai-sdk\|langchain\|langgraph" -- srv mock-bank` → no output, exit 1. `git grep -n -E "process\.env\|console\." -- srv` → no output, exit 1 (same for `-- mock-bank`: no output). |
| AC-5 | Met | `test/adapters/index.test.ts`: "binds the simulated closing task adapter in mode SIMULATED (F-03 AC-5)", "binds the simulated ledger adapter ...", "binds the bank adapter ...", "exposes every port operation to a caller that names no adapter (F-03 AC-5, AD-05)" pass. Implementation `srv/adapters/index.ts:19-21`. |
| AC-6 | Met | "fails in mode LIVE with a plain-language error that live mode is not available (F-03 AC-6)", "returns no port object under the label LIVE (F-03 AC-6)" pass. `srv/adapters/index.ts:23` throws before any adapter is constructed. |
| AC-7 | Met | `test/adapters/sim/closing-task-adapter.test.ts`: "lists 42 closing tasks for 1010 in 10/2026", "numbers the tasks 1 to 42, each sequence once", "flags exactly 5 tasks as open", "gives every task an owner and an owner team", "returns \"Confirm inventory valuation\" as open task 39 of Inventory Accounting", "names open task 38 \"Post goods-in-transit adjustments\" of Logistics Accounting as predecessor of task 39" (all F-03 AC-7) pass. |
| AC-8 | Met | "returns an empty list for company code 1710 (F-03 AC-8)", "returns an empty list for period 11/2026 (F-03 AC-8)" pass. |
| AC-9 | Met | `test/adapters/sim/ledger-adapter.test.ts`: "lists 8 receipts for 1010 in 10/2026 (F-03 AC-9)", "returns every receipt in EUR", "returns the eight seeded amounts as exact decimal strings (F-03 AC-9, R4)", "passes the 48,200.00 receipt of DS08 through unchanged from the seed (F-03 AC-9, R4)" pass. |
| AC-10 | Met | "returns no receipt created after a timestamp taken after the seed was loaded", "returns exactly the receipt of 12,400.00 EUR inserted after since", "returns 9 receipts without since after the insert" (F-03 AC-10) pass; `createdAt > since` at `srv/adapters/sim/ledger.adapter.ts:228-229`. |
| AC-11 | Met | "returns the three months before 10/2026 for DS08 in ascending order with the raw amounts (F-03 AC-11, R13)", "returns no average or other computed figure (F-03 AC-11, R13)" pass. |
| AC-12 | Met | "returns the three uncleared intercompany items of 1010 and 1710 with the seeded values (F-03 AC-12, R4)", "computes no difference: every item carries only the open item elements (F-03 AC-12)" pass. |
| AC-13 | Met | "returns both uncleared customer items of DC03, including the one of 09/2026", "returns item 9000000931 with reference INV-90031 of period 09/2026 in EUR" (F-03 AC-13) pass. |
| AC-14 | Met | "returns exactly one candidate for DC03 and 6,480.00 (F-03 AC-14, R10)", "returns no item for amount 6,480.00 and the bank reference TRF-77310 (F-03 AC-14, R10)" pass. |
| AC-15 | Met | `test/adapters/bank/bank-adapter.test.ts`: "reads exactly the one seeded line of 1010 with all values unchanged (F-03 AC-15, R4)", "returns an empty list for company code 1710 (F-03 AC-15)" pass, against the mock bank started in the test. |
| AC-16 | Met | "changes no row of the sim tables while reading (F-03 AC-16)" in `closing-task-adapter.test.ts` and `ledger-adapter.test.ts` pass (full snapshot of the six sim tables, `test/helpers/sim-snapshot.ts`). |
| AC-17 | Met | `test/adapters/sim/ledger-posting-adapter.test.ts`: "starts from no journal entry for 10/2026", "returns document number 0100000001 for the first posting of 1010 (F-03 AC-17, R4)", "writes exactly two lines under 0100000001 with debits and credits of 25,000.00 each", "keeps accounts, company code, period, date, reference and currency unchanged", "records the agent AGENT_ACCR_01 as poster on both lines (F-03 AC-17, R9)", "stores the idempotency key K1 on both lines (F-03 AC-17, R6)" pass. Elements `postedBy`, `idempotencyKey` at `db/sim-schema.cds:80-81`. |
| AC-18 | Met | "returns the stored number 0100000001 when K1 is posted again (F-03 AC-18, R6)", "writes no line when K1 is posted again (F-03 AC-18, R6)" pass. |
| AC-19 | Met | "returns 0100000002 for a second entry with key K2 (F-03 AC-19)", "returns the same numbers for the same calls after the journal is reset (F-03 AC-19)", "numbers postings per company code: the first posting of 1710 gets 0100000001 (F-03 AC-19)" pass. |
| AC-20 | Met | "returns clearing document number 1400000001 for item 9000000931 against TRF-77310 (F-03 AC-20, R6)", "returns the stored number 1400000001 when K3 is repeated", "changes no open item when K3 is repeated", "lists only 9000001032 of 2,210.00 for DC03 after the clearing", "writes no journal line for a clearing", "numbers clearings per company code ..." pass. |
| AC-21 | Met | "rejects an entry whose debits 25,000.00 differ from its credits 24,000.00 (F-03 AC-21, R7)", "rejects an entry without lines (F-03 AC-21, R7)", "consumes no document number for a rejected entry: the next posting gets 0100000003 (F-03 AC-21, R7)" pass. Validation before insert: `srv/adapters/sim/ledger.adapter.ts:166-189`, called at line 302. |
| AC-22 | Met | "rejects clearing the already cleared item 9000000931 with a new key and names it (F-03 AC-22, R7)", "rejects clearing the unknown document number 9999999999 and names it (F-03 AC-22, R7)" (both assert the OpenItems snapshot unchanged), "consumes no clearing number for a rejected clearing ..." pass. |
| AC-23 | Met | "fails within 5 seconds when nothing listens at the address (F-03 AC-23, R7)", "writes exactly one log entry through cds.log when nothing listens (F-03 AC-23, R7)", "gives up after the 5-second timeout when the service never answers (F-03 AC-23, R7)" (asserts 4,500 to 6,000 ms) pass. Timeout from `package.json` `cds.requires.bankMock.credentials.requestTimeout: 5000`; log at `srv/adapters/bank/bank.adapter.ts:125`. |
| AC-24 | Met | "fails on an answer with status 500 (F-03 AC-24, R7)", "fails on a 200 answer in which one line has no amount, returning no partial data (F-03 AC-24, R7)" pass. Whole-answer validation `srv/adapters/bank/bank.adapter.ts:64-69`. |
| AC-25 | Met | `test/mock-bank/server.test.ts`: "answers GET /statement-lines?companyCode=1010 with 200 and JSON (F-03 AC-25)", "serves the one seeded line of 1010 with amount \"6480.00\" as a string (F-03 AC-25, R4)", "names every element of the line as sim.BankLines does (F-03 AC-25)" pass. Manual run below shows the same body. |
| AC-26 | Met | "answers companyCode=1710 with 200 and []", "answers a since after the start with 200 and []", "answers a request without companyCode with 400", "answers since=yesterday with 400", "answers POST /statement-lines with 405 and Allow: GET", "answers GET /unknown with 404" (F-03 AC-26) pass. |
| AC-27 | Met | Re-run on the commit: `git grep -n -E "https?://" -- test` → one line, `test/helpers/http-stand-in.ts:22:    url: \`http://127.0.0.1:${port}\``. Tests "listens on 127.0.0.1 only (F-03 AC-27, TEST-04)", "stops when closed (F-03 AC-27, TEST-04)", "runs the mock bank on 127.0.0.1 and stops it (F-03 AC-27, TEST-04)" pass; stand-ins closed in `afterAll` (`test/adapters/bank/bank-adapter.test.ts:95-97`). No test needs `cds watch` or a network. |
| AC-28 | Met | Manual run by the verifier (ports 4014/4015 to avoid clashes; processes stopped afterwards). `npx tsx mock-bank/main.ts --port 4015` output: `[mock-bank] - serving 1 statement lines at http://127.0.0.1:4015/statement-lines`, `[mock-bank] - mock bank started at http://127.0.0.1:4015`, `[mock-bank] - GET /statement-lines answered 200`. `curl -i "http://127.0.0.1:4015/statement-lines?companyCode=1010"` → `HTTP/1.1 200 OK`, `Content-Type: application/json`, body `[{"ID":"000000f0-0000-4000-8000-000000000001","companyCode":"1010","houseBank":"DEMO1","valueDate":"2026-10-02","businessPartner":"DC03","payerName":"Demo Customer 03","reference":"TRF-77310","amount":"6480.00","currency":"EUR","createdAt":"2026-12-04T04:58:12.350Z"}]`. `npx cds watch --port 4014`: `init from db\data\sim-BankLines.csv`, `serving DemoAdminService`, `serving GovernanceService`, `serving WorkspaceService`, `server listening on { url: 'http://localhost:4014' }`, `server v10.2.2 launched in 3897 ms`; no error or warning line. Log and body contain no SAP/Joule name, no `@`, no password or secret. Tests "serves no SAP or Joule identity, e-mail address or credential (F-03 AC-28, R8)" and "logs no SAP or Joule identity, ... (F-03 AC-28, R8)" pass. |
| AC-29 | Met for commits and branch; STATUS row open by design | Re-run: `git log main..HEAD --format=%s` → `feat(srv): add ports, simulated adapters and the mock bank` (GIT-01: type(scope), lower case, imperative, 58 characters). `git branch --show-current` → `feature/20261204_04_ports-and-adapters` (GIT-02). `docs/work/STATUS.md:15` shows F-03 `In progress`, table format unchanged; plan task 12 sets `Done` after this verdict (not blocking, per orchestrator). |

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R4 | AC-9, AC-12, AC-15, AC-17, AC-25 tests carry `R4` | Exact decimal strings (`"48200.00"`, `"6480.00"`), document numbers from the adapter (`0100000001`, `1400000001`) | Met |
| R6 | AC-17, AC-18, AC-20 tests carry `R6` | Repeat with same key returns stored number and writes nothing (row count and OpenItems snapshot); new key on cleared item fails | Met |
| R7 | AC-10 (malformed since), AC-21, AC-22, AC-23, AC-24 tests carry `R7` | Unbalanced, empty, cleared, unknown, unreachable, hanging (4.5 to 6 s), HTTP 500, partly malformed answer; no number consumed on failure | Met |
| R8 | AC-28 tests carry `R8` | Body and log lines | Met |
| R9 | "records the agent AGENT_ACCR_01 as poster on both lines (F-03 AC-17, R9)" | Poster stored; ports do no permission check (as specified) | Met |
| R10 | AC-14 tests carry `R10` | One candidate for DC03 + 6,480.00; none for amount + bank reference | Met |
| R13 | AC-11 tests carry `R13` | Exactly the keys of `AccrualHistoryEntry`, no computed figure | Met |

## Checks run

| Command | Result line |
|---|---|
| `npm run lint` | exit 0; all nine steps `pass` |
| `npm test` | `Test Suites: 14 passed, 14 total`, `Tests: 196 passed, 196 total`, exit 0 |
| `npx jest test/ports test/adapters test/mock-bank` | `Test Suites: 7 passed, 7 total`, `Tests: 83 passed, 83 total` |
| `git diff main --stat -- tools/lint` | no output |
| `git grep -n -E "@sap-ai-sdk\|langchain\|langgraph" -- srv mock-bank` | no output, exit 1 |
| `git grep -n -E "process\.env\|console\." -- srv` (and `-- mock-bank`) | no output, exit 1 |
| `git grep -n -E "https?://" -- test` | `test/helpers/http-stand-in.ts:22` (127.0.0.1 only) |
| `git log main..HEAD --format=%s` | `feat(srv): add ports, simulated adapters and the mock bank` |
| `git diff main --name-only` filtered for `.env`, `default-env`, `.cdsrc-private` | no output |

## Scope and architecture

- Files changed outside the plan: none. The 24 changed files are the plan's files plus `test/helpers/sim-snapshot.ts` (recorded in the plan's "Tests written") and `docs/work/STATUS.md` (row set to `In progress`).
- Behaviour no criterion asks for: none of substance; per-company-code numbering for 1710 and malformed `since` failure are named in the spec (open question 6) and plan.
- Tests changed to fit the implementation: none observed; the test names match the plan's "Tests written" table.
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: none. The adapters compute only the balance check (integer cents) and the next document number, both part of the port contract (spec open questions 6, R7). No model access; no AI SDK; ports type-only.
- Non-negotiables: no SAP or Joule identity in the added lines (only `@sap/cds` package imports and the test regex for the identity check); seed data synthetic (`Demo Customer 03`, `DEMO1`); no credential file; `cds.log` for logging; configuration through `cds.env`.

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|

None.

## Notes (not blocking)

- `package.json` `cds.requires.bankMock`: the `[production]` profile adds `credentials.destination` while CAP merges profiles deeply, so `credentials.url: http://localhost:4005` likely stays alongside the destination on BTP. Check in F-08 when the destination is set up.
- `ClearingRequest.bankReference` and `clearedBy` are accepted but not stored in simulated mode (the plan says so for `clearedBy`; nothing asks for `bankReference` to be stored).
- `mock-bank/main.ts` uses `process.argv` and `process.exitCode` (not `process.env`); the lint kit accepts it.
