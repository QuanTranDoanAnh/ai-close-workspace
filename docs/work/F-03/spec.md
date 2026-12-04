---
id: F-03
title: Ports and simulated adapters, mock bank service
priority: Must
status: approved
sources: architecture-spec 1.2, 2 (AD-05), 4, 5.3, 5.6, 7.2, 7.3, 7.6, 10, 11, 12, 14 (WP1), 15 (T4); intent-spec 6, 10 (R4, R6, R7, R9, R10, R13), 12, 13, INT-04, INT-05, INT-06, INT-08, INT-10, INT-13; development-standards 2, 5 (SRV-10, SRV-11, SRV-12, SRV-15), 6, 10 (BTP-08), 12 (FILE-02, FILE-03), 13 (TEST-03, TEST-04); docs/work/F-02/spec.md (open questions 1, 5, 6)
---

# F-03 Ports and simulated adapters, mock bank service

## Intent

The presenter wants the agents to work on the same storyline data in every rehearsal and on stage, without a demo tenant and without a network dependency beyond the prototype itself. The developer of the agents (F-05, INT-03, INT-06, INT-13) wants one narrow, mode-independent way to read closing tasks, receipts, accrual history, open items and bank lines, and to post and clear, so that agent code never knows whether it runs in simulated or live mode (AD-05). The IT lead in the audience wants to see that one finance input comes from a system outside the ERP: the bank statement lines come from a separate mock bank service that stands in for a non-SAP system (architecture 1, 5.6). This item delivers the three data ports, their simulated adapters over the `sim` data seeded in F-02, the bank adapter, and the mock bank service. Nothing new is visible on a screen.

## Scope

In scope:

- Three ports, as type-only contracts (SRV-10: no classes, no runtime code in the ports folder). Operation names are the contract that later agents call; parameter and result shapes are fixed in the plan.

  | Port | Operation | Returns |
  |---|---|---|
  | `ClosingTaskPort` | `listClosingTasks(companyCode, fiscalPeriod)` | All tasks with title, sequence, owner, owner team, open flag and predecessor |
  | `LedgerPort` (read) | `listUninvoicedReceipts(companyCode, fiscalPeriod, since?)` | Goods received, not invoiced |
  | `LedgerPort` (read) | `listAccrualHistory(companyCode, supplier, beforePeriod, months)` | The raw monthly amounts, no average (R13) |
  | `LedgerPort` (read) | `listIntercompanyItems(companyCode, partnerCompanyCode, fiscalPeriod)` | Uncleared items of both company codes that name each other as partner |
  | `LedgerPort` (read) | `listOpenItems(companyCode, accountType, filter)` with optional business partner, amount, reference | Uncleared items, any fiscal period |
  | `LedgerPort` (post) | `postJournalEntry(entry)` | The document number |
  | `LedgerPort` (post) | `clearOpenItem(request)` | The clearing document number; the item is flagged cleared, no journal lines (open question 8) |
  | `BankPort` | `listBankLines(companyCode, since?)` | Bank statement lines |

- Simulated adapters for `ClosingTaskPort` and `LedgerPort` over `sim.ClosingTasks`, `sim.Receipts`, `sim.AccrualHistoryEntries`, `sim.OpenItems` and `sim.JournalEntries` (architecture 5.6 with the F-02 name `AccrualHistoryEntries`).
- One bank adapter for `BankPort` that calls the mock bank service over HTTP, used in both modes (architecture 5.6). Its address comes from configuration read through `cds.env` locally and from the destination `BANK_MOCK` on BTP (SRV-12, BTP-08).
- The mock bank service: a small TypeScript REST service, separate from the CAP service, with one read endpoint for bank statement lines that serves the bank line seeded in F-02 (F-02 open question 5). It runs as its own process and loads the lines from the F-02 seed file for `sim.BankLines` at start; it has no database binding (open question 1). No authentication locally; authentication on BTP is decided in F-08 (open question 2).
- A binding that, given a mode (`SIMULATED` or `LIVE`), supplies the three ports. The caller passes the mode (from the run or from setting `MODE`); in F-03 only `SIMULATED` has adapters, and `LIVE` fails (open question 3).
- Failure behaviour of all adapters for R7: a failed read or write is reported as a failure, never as an empty or partial result.
- Idempotent posting and clearing at the port, keyed by an idempotency key supplied by the caller (R6, architecture 7.6; open question 5).
- Deterministic document numbers in simulated mode (R4 origin is the adapter, never a model): postings from `0100000001`, clearings from `1400000001`, sequential per company code (open question 6).
- A poster element on `sim.JournalEntries` that holds the technical user of the posting agent (open question 7; a small change to the F-02 `sim` model).

Why `ModelPort` is not defined here: its only adapters are the generative AI hub adapter and the replay adapter, both F-05, and its only consumers are the orchestrator, agents and conversation handler of F-05 and later. Defining it now would leave a contract without an adapter, a consumer or a test, and its shape depends on F-05 decisions (structured output, prompt hash for replay, usage counting). F-03 therefore imports no AI SDK at all.

Out of scope (and the work item that covers it):

- `ModelPort`, the generative AI hub adapter, the replay adapter and stored scripted responses: F-05.
- Agent tools (`listUninvoicedReceipts` etc. as model tools with `zod` schemas), the tool-calling loop, matching logic, handoffs, and the step status `FAILED` written after a tool failure: F-05, INT-03, INT-06.
- Policy decisions (R1, R2, R3, R9, R10), impact and anomaly calculation (R13), proposal lifecycle, creation and storage of idempotency keys on proposals, trace writer: F-04.
- Live adapters for `ClosingTaskPort` and `LedgerPort` against the ERP demo tenant, the asynchronous clearing poll (T4), one destination per agent user: F-09.
- Reversal postings (live mode, INT-04): F-09 with INT-04. In simulated mode a reversal only returns the proposal to pending (INT-04), so no port operation is needed now.
- The `setMode` action and the visible mode indicator: INT-10. Reset of journal entries, cleared flags and the document number sequence: INT-10.
- The "inject event" action that creates the 12,400.00 EUR receipt, and the scheduler that passes `since`: INT-13.
- Deployment of the mock bank as module `closeworkspace-bank-mock`, its destination `BANK_MOCK` and any authentication on BTP: F-08.

## Acceptance criteria

All port calls below go through the binding for mode `SIMULATED` on the F-02 seed data, unless stated otherwise. "Fails" means the call rejects with an error that names the port and the cause; it does not resolve with an empty or partial result.

| ID | Given | When | Then |
|---|---|---|---|
| AC-1 | The F-03 branch | `npm run lint` is run | All nine steps pass with exit code 0. No suppression comment is added. `git diff main --stat -- tools/lint` prints nothing. |
| AC-2 | The F-03 branch | `npm test` is run | 0 failed suites, exit code 0; the F-01 and F-02 tests still pass; every test written for this item carries `(F-03 AC-n)` in its name; the tests of AC-21 to AC-24 also carry `R7`, those of AC-18 and AC-20 carry `R6` (TEST-03). |
| AC-3 | The source under `srv/` | The ports folder is inspected and `npm run lint:es` is run | Exactly three port contracts exist, `ClosingTaskPort`, `LedgerPort`, `BankPort`, each with the operations of the Scope table; the ports folder contains types only (no class, no function body); no `ModelPort` exists yet; the boundary rules of SRV-10 pass. |
| AC-4 | The source under `srv/` and `mock-bank/` | `git grep -n -E "@sap-ai-sdk\|langchain\|langgraph" -- srv mock-bank` and `git grep -n -E "process\.env\|console\." -- srv` are run | Both print nothing (SRV-10, SRV-12, SRV-15). |
| AC-5 | Mode `SIMULATED` | The binding is asked for the three ports | `ClosingTaskPort` and `LedgerPort` are the simulated adapters, `BankPort` is the bank adapter; the same caller code obtains them without naming an adapter (AD-05). |
| AC-6 | Mode `LIVE` and no live adapter (F-09 not built) | The binding is asked for the ports | The binding fails with a plain-language error that live mode is not available, and no simulated data is returned under the label `LIVE`. |
| AC-7 | The seed | `listClosingTasks("1010", "10/2026")` is called | 42 tasks, exactly 5 with open flag true; every task has owner, owner team and sequence 1 to 42. "Confirm inventory valuation" (sequence 39, team Inventory Accounting) is open and its predecessor is "Post goods-in-transit adjustments" (sequence 38, team Logistics Accounting), also open (scene 4). |
| AC-8 | The seed | `listClosingTasks("1710", "10/2026")` and `listClosingTasks("1010", "11/2026")` are called | Each returns an empty list (no failure). |
| AC-9 | The seed | `listUninvoicedReceipts("1010", "10/2026")` is called without `since` | 8 receipts in EUR with amounts 25,000.00, 4,800.00, 7,350.00, 9,900.00, 12,750.00, 3,260.00, 18,600.00 and 48,200.00. The 48,200.00 receipt has supplier `DS08`, purchase order `4500001008`, material document `5000002008`, posting date 2026-10-09, accounts `51000000` and `21900000`: every value equal to the seed, without rounding or reformatting (R4). |
| AC-10 | The seed, and a `since` timestamp taken after the seed was loaded | `listUninvoicedReceipts("1010", "10/2026", since)` is called; then a test inserts one receipt of 12,400.00 EUR for 1010, 10/2026 (standing in for the INT-13 injection) and calls it again | The first call returns 0 receipts; the second returns exactly 1, amount 12,400.00 EUR (scene 5; open question 4). Without `since` the second call returns 9. |
| AC-11 | The seed | `listAccrualHistory("1010", "DS08", "10/2026", 3)` is called | Exactly three entries for 07/2026, 08/2026, 09/2026 with 15,300.00, 16,100.00, 16,900.00 EUR. The result contains no average or other computed figure (R13). |
| AC-12 | The seed | `listIntercompanyItems("1010", "1710", "10/2026")` is called | Exactly 3 uncleared items: document `9000001001` (1010, customer, 8,400.00, reference `IC-2026-1001`), document `5100001001` (1710, supplier, 8,400.00, reference `IC-2026-1001`), document `9000001002` (1010, customer, 3,150.00, reference `IC-2026-1002`). The port computes no difference (scene 2). |
| AC-13 | The seed | `listOpenItems("1010", CUSTOMER, {businessPartner: "DC03"})` is called | Exactly 2 items: `9000000931` 6,480.00 EUR reference `INV-90031` (period 09/2026) and `9000001032` 2,210.00 EUR. Items from earlier periods are included. |
| AC-14 | The seed | `listOpenItems("1010", CUSTOMER, {businessPartner: "DC03", amount: 6480.00})` and `listOpenItems("1010", CUSTOMER, {amount: 6480.00, reference: "TRF-77310"})` are called | The first returns exactly one item, `9000000931` (R10 has one candidate, scene 3); the second returns none (the bank line cannot be auto-matched on amount and reference). |
| AC-15 | The seed and the mock bank running | `listBankLines("1010")` is called through `BankPort` | Exactly one line: business partner `DC03`, payer "Demo Customer 03", reference `TRF-77310`, amount 6,480.00 EUR, value date 2026-10-02, house bank `DEMO1`. `listBankLines("1710")` returns an empty list. |
| AC-16 | Any of AC-7 to AC-15 | The sim tables are counted before and after the read calls | No row is inserted, changed or deleted by a read operation. |
| AC-17 | No journal entry for 10/2026 | `postJournalEntry` is called for company code 1010, period 10/2026, posting date 2026-10-31, reference `4500001001`, idempotency key K1, posting user `AGENT_ACCR_01`, with debit `51000000` 25,000.00 and credit `21900000` 25,000.00 EUR | It returns document number `0100000001` (open question 6); `sim.JournalEntries` holds exactly two lines with that number, debits and credits each 25,000.00, accounts, date and reference unchanged; both lines record poster `AGENT_ACCR_01` (open question 7). |
| AC-18 | The posting of AC-17 | `postJournalEntry` is called again with key K1 (R6) | It returns the same document number; `sim.JournalEntries` still holds two lines for it (open question 5). |
| AC-19 | The posting of AC-17 | A second entry with key K2 is posted | It returns `0100000002`; the two numbers differ. After the same sequence of calls on a fresh seed, the same numbers are returned (repeatability, architecture 12). |
| AC-20 | The seed | `clearOpenItem` is called for open item `9000000931` against bank line `TRF-77310`, key K3, user `AGENT_AR_01`; then again with K3; then `listOpenItems("1010", CUSTOMER, {businessPartner: "DC03"})` | The first call returns clearing document number `1400000001`; the repeated call returns the same number and changes nothing (R6); the item is cleared, so the list returns only `9000001032` 2,210.00 EUR. No journal line is written (open question 8). |
| AC-21 | An entry whose debits (25,000.00) differ from its credits (24,000.00), or which has no lines | `postJournalEntry` is called | It fails; no journal line is written and no document number is consumed (INT-05, R7). |
| AC-22 | An open item that is already cleared, or a document number that does not exist | `clearOpenItem` is called with a new key | It fails with a plain-language cause; nothing changes (R7). |
| AC-23 | The bank adapter pointed (through `cds.env`) at a local address where nothing listens | `listBankLines("1010")` is called | It fails within 5 seconds (open question 2) and well within the 30-second step budget (architecture 5.3); it does not return an empty list; one log entry is written through `cds.log` (R7). |
| AC-24 | A stand-in for the mock bank started by the test that answers `500`, and one that answers `200` with a line missing its amount | `listBankLines("1010")` is called against each | Both calls fail; neither returns the valid lines of a partly malformed answer (R7: no partial data). |
| AC-25 | The mock bank started locally | `GET /statement-lines?companyCode=1010` is called | HTTP 200, JSON body, an array with the one line of AC-15, with element names equal to those of `sim.BankLines` and amount `6480.00` (open questions 1, 2). |
| AC-26 | The mock bank started locally | `GET /statement-lines?companyCode=1710`, `GET /statement-lines?companyCode=1010&since=<a timestamp after start>`, `GET /statement-lines`, `GET /statement-lines?companyCode=1010&since=yesterday`, `POST /statement-lines`, `GET /unknown` are called | 200 with `[]`; 200 with `[]`; 400; 400; 405; 404, in that order (open question 2). |
| AC-27 | The tests of this item | `git grep -n -E "https?://" -- test` is run and the adapter tests are read | Only `localhost` or `127.0.0.1` addresses appear; the bank adapter tests start the mock bank (or a stand-in) inside the test and stop it afterwards; no test needs a network connection or a running `cds watch` (TEST-04). |
| AC-28 | The installed project | `npx cds watch` and the mock bank start command named in the plan are run, and `listBankLines("1010")` is triggered through the local service (or the mock bank URL is opened) | Both start without an error; the mock bank answers as in AC-25. The mock bank data and logs contain no SAP or Joule identity, no e-mail address and no credential (intent 11, R8). |
| AC-29 | The feature branch and `docs/work/STATUS.md` | `git log main..HEAD --format=%s` and the F-03 row are read | Commit subjects follow GIT-01, the branch name follows GIT-02, and the F-03 row shows `Done` with the table format unchanged. |

## Rules that apply

| Rule | What it means for this work item |
|---|---|
| R4 | Amounts, account numbers, document numbers and dates pass through the adapters unchanged (AC-9, AC-12, AC-15, AC-17); document numbers originate in the adapter, never in a model (AC-17, AC-19). |
| R6 | A repeated posting or clearing with the same key returns the stored number and creates nothing (AC-18, AC-20; open question 5). The key itself is created and stored by the proposal lifecycle in F-04. |
| R7 | Every adapter reports failure as a failure, never as an empty or partial result (AC-21 to AC-24). Stopping the step and the plain-language activity entry belong to F-05. |
| R9 | The ports do not check permissions; the policy engine checks the intersection before every tool call (F-04). The posting user is passed in, so that the agent, not a human, is the poster (INT-08; open question 7). |
| R10 | The port returns all candidates for a business partner and amount; it does not decide uniqueness (AC-14). The decision is F-04 and INT-06. |
| R13 | The accrual history is returned raw; no average is computed in the adapter (AC-11). |
| R8 | The mock bank serves demo names only (AC-28). |
| R1, R2, R3, R5, R11, R12 | No effect on this item. `since` is only a filter here; R12 belongs to INT-13. |
| FD-01 to FD-18 | No screen is built. |
| AD-05 | One code path for both modes: callers get ports from the binding and never name an adapter (AC-5). |
| SRV-10, SRV-11, SRV-12, SRV-15, TS-01 to TS-11, FILE-02, FILE-03, TEST-03, TEST-04, BTP-08 | Ports are types only; adapters import ports and CAP only; no AI SDK; configuration through `cds.env`; logging through `cds.log`; TypeScript in `mock-bank/` too; role suffixes; rule IDs in test names; no live call in tests; destination `BANK_MOCK`. |

## Demo check

Scene: none on screen; the ports prepare scenes 1 to 5. The developer does: starts the mock bank and `npx cds watch`, opens `/statement-lines?companyCode=1010` on the mock bank, and runs `npx jest test/adapters`. The developer sees: one bank line of 6,480.00 EUR from "Demo Customer 03" with reference `TRF-77310`, and passing tests that read 42 closing tasks with 5 open, 8 receipts including 48,200.00 EUR, the history 15,300.00 / 16,100.00 / 16,900.00 EUR for `DS08`, the intercompany receivable of 3,150.00 EUR without counterpart, exactly one open invoice of `DC03` for 6,480.00 EUR, and a balanced posting of 25,000.00 EUR that returns the same document number when repeated.

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| 1 | Where does the mock bank get its data and how does it run? F-02 seeded `sim.BankLines` in the database "to be served by the F-03 mock bank", but architecture 1.2 and 11 make the mock bank a separate Node.js module (`closeworkspace-bank-mock`) standing in for a non-SAP system, with no database binding listed. | (a) Separate process that loads the bank lines from the F-02 seed file for `sim.BankLines` at start-up (one source of the values, no database binding; the database table stays unused by the server); (b) separate process bound to the same database, reading `sim.BankLines` (one data source, but a "non-SAP system" sharing the prototype's schema, and an extra binding in F-08); (c) mounted inside the CAP process under its own path, reading `sim.BankLines` (simplest locally, contradicts architecture 11 and weakens the "outside system" story). | (a) Own process that loads the F-02 seed file for `sim.BankLines` at start; no database binding. (user, 2026-12-04) |
| 2 | The mock bank interface is not specified beyond "one endpoint that returns statement lines". | Path and parameters: (a) `GET /statement-lines` with `companyCode` required (400 if missing), `since` optional ISO timestamp (400 if malformed), 405 for other methods, 404 for other paths, as in AC-26; (b) the same but `companyCode` optional (all lines when missing). Authentication: (i) none locally, none on BTP (synthetic data only); (ii) none locally, technical authentication through destination `BANK_MOCK` on BTP (decided in F-08). Call timeout of the bank adapter: (x) 5 seconds; (y) 10 seconds. | (a) `companyCode` required; (ii) no authentication locally, BTP authentication decided in F-08; (x) 5-second timeout. (user, 2026-12-04) |
| 3 | What happens when the mode is `LIVE` before F-09 exists? Intent assumption 12.2 says the demo then runs in simulated mode only; architecture 5.6 says closing tasks may stay in the simulated store in both modes. | (a) The binding fails with "live mode not available" and no run starts in `LIVE` (honest, AC-6); (b) fall back silently to simulated adapters with a log warning (risks showing sample data labelled as live, intent 11 honesty); (c) `ClosingTaskPort` uses the simulated adapter in both modes, `LedgerPort` fails as in (a). | (a) The binding fails with "live mode not available". (user, 2026-12-04) |
| 4 | What does `since` compare against? Architecture 5.3 says the scheduled check passes "the time of the previous check"; `sim.Receipts.postingDate` and `sim.BankLines.valueDate` are dates without time. | (a) The record's creation timestamp (`createdAt`), so an item injected after the previous check is found exactly once (AC-10); (b) the posting or value date, at day granularity (an item injected on the same day as the previous check is missed or found twice). | (a) The record's `createdAt`. (user, 2026-12-04) |
| 5 | Is posting and clearing idempotent at the port, in addition to the proposal lifecycle of F-04? Architecture 7.6 says "Posting uses an idempotency key stored before the call. A repeated request returns the stored document number", without saying where. | (a) Yes: both operations take a key; a repeated key returns the stored number and writes nothing (AC-18, AC-20); (b) no: the port posts every call; R6 is enforced only in F-04 before the port is called. | (a) Yes, idempotent at the port as well. (user, 2026-12-04) |
| 6 | Which document numbers does the simulated ledger issue? R4 requires that a model never originates them; architecture 12 requires the same result on every run. | (a) A sequential 10-digit range per company code starting at a fixed value (for example `0100000001`), reset to its start by Reset (INT-10), so the first posting of every rehearsal has the same number; (b) any unique 10-digit number (not repeatable between rehearsals); and for clearings: (i) the same range; (ii) a separate range (for example `1400000001`). | (a) Sequential per company code, reset by Reset; (ii) postings from `0100000001`, clearings from `1400000001`. (user, 2026-12-04) |
| 7 | How is the agent recorded as poster in simulated mode? INT-08 says a human never appears as actor of an agent action; `sim.JournalEntries` (F-02) has no poster element, only the managed `createdBy`. | (a) Add a poster element to `sim.JournalEntries` holding the technical user, for example `AGENT_ACCR_01` (small change to the F-02 sim model); (b) write the lines with the technical user as the request user, so `createdBy` holds it; (c) not recorded in the sim ledger; the trace event of F-04 is the only record. | (a) Add a poster element to `sim.JournalEntries`. (user, 2026-12-04) |
| 8 | What does a clearing write in simulated mode? The seed has no bank clearing account, and the check value of intent 13 counts "postings and clearings" together. | (a) Mark the open item cleared and write a clearing document to `sim.JournalEntries` (debit a bank clearing account, credit the receivable `12100000`, 6,480.00 EUR), which needs a bank clearing account added to the seed or settings; (b) mark the open item cleared and return a clearing document number, no journal lines. | (b) Cleared flag plus a clearing document number; no journal lines. (user, 2026-12-04) |
