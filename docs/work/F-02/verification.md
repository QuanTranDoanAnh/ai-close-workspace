---
id: F-02
verdict: PASS
verified-against: feature/20261204_02_domain-model at 7275c34 plus the uncommitted fix of db/_i18n/i18n.properties (fix round 1), compared with main
date: 2026-12-04
---

# Verification of F-02

Independent verification by spec-verifier. Every command below was re-run on 2026-12-04; the developers' evidence was not relied on. AC-1 to AC-23 are met. AC-5 failed in the first round because its grep printed two lines (finding 1); after fix round 1 (two comments in `db/_i18n/i18n.properties` reworded, no other file changed) AC-5, `npm run lint` and `npm test` were re-run and pass. AC-24 is met except for the STATUS row, which the orchestrator sets to `Done` after a passing verdict; it is recorded as pending, not as a finding. AC-22 has two points that need a person (manual checks below).

Runtime: Node.js `v24.19.0`.

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | pass | `npm run lint`, exit 0: `pass es`, `pass format`, `pass types`, `pass cds`, `pass files`, `pass fiori`, `pass i18n`, `pass btp`, `pass ui5`; each checker `0 error(s), 0 warning(s)`. `git diff main --stat -- tools/lint`: `tools/lint/selftest/fixtures.mjs  4 +++-`, `tools/lint/standards.config.mjs  2 +-`. Content: `standards.config.mjs:111` `enumElements` has `messageIntent` replaced by `intent` and `code` added (open question 2); `fixtures.mjs:84,104` good fixture `type SettingCode : String enum { AUTO_POST_LIMIT; }`, `key code : SettingCode`; `fixtures.mjs:338` bad fixture `code : String(10)` (plan decision 1). Nothing else in the kit. `npm run lint:selftest`: `self-test passed`, exit 0. Added lines of `git diff main` searched for `eslint-disable`, `ts-ignore`, `ts-expect-error`, `ts-nocheck`, `prettier-ignore`, `ui5lint-disable`, `.skip(`, `.only(`, `xit(`, `xdescribe`: no match. |
| AC-2 | pass | `npm test`: `Test Suites: 7 passed, 7 total`, `Tests: 113 passed, 113 total`, exit 0. F-01 tests pass: `WorkspaceService serves the index page (F-01 AC-5)`, `... serves the service root (F-01 AC-5)`, `... runs on in-memory SQLite (F-01 AC-5)`, `GovernanceService serves the service root (F-01 AC-5)`, `DemoAdminService serves the service root (F-01 AC-5)`. The other 108 test names all carry `(F-02 AC-n)` (listed from `npx jest --json`). |
| AC-3 | pass | `domain model (db/schema.cds) defines exactly the 15 domain entities in namespace closeworkspace (F-02 AC-3)`, `... has Agents, ModelUsageStats and Settings instead of AgentRegistry, ModelUsage and Config (F-02 AC-3)`: pass. `npx cds compile db --to csn`, entities of `closeworkspace`: `AgentActions,Agents,EvidenceItems,Handoffs,MappingEntries,Messages,ModelUsageStats,PlanSteps,ProposalLines,Proposals,Runs,ScheduledChecks,Settings,Signals,TraceEvents` (15). |
| AC-4 | pass | `simulated-mode model (db/sim-schema.cds) defines exactly the six entities of namespace sim (F-02 AC-4)`, `... exposes no sim entity in any service (F-02 AC-4)`: pass. CSN: `sim.AccrualHistoryEntries,sim.BankLines,sim.ClosingTasks,sim.JournalEntries,sim.OpenItems,sim.Receipts`. `srv/*-service.cds` project only on `closeworkspace.*`; the `cds watch` index page lists no `sim` entity set. |
| AC-5 | pass | `... names the renamed elements intent, isQuickDecision, isAnomaly, code and value (F-02 AC-5)`, `... has no element messageIntent, quickDecision, anomaly, configKey or configValue on any entity (F-02 AC-5)`, `... keys Agents by code, not by agent (F-02 AC-5)`: pass; `db/schema.cds:53,55,88,154,180-181`. After fix round 1, `git grep -n -E "messageIntent|quickDecision|configKey|configValue|anomaly" -- db srv`: no output, exit 1 (same result with `grep -rn` over the working tree, which includes the uncommitted fix). `db/_i18n/i18n.properties:133` now reads `#XFLD: Whether a proposal is flagged as unusual`, `:145` `#XFLD: Average used to flag an unusual amount`. First round: the grep printed these two comment lines (finding 1, resolved). |
| AC-6 | pass | 16 tests `domain model (db/schema.cds) types <element> of <Entity> with an enum from db/types.cds with exactly the listed values (F-02 AC-6)` (Runs status/mode/scenario, Messages role/intent, PlanSteps, AgentActions, Proposals status/reasonCode, Handoffs, ScheduledChecks, Signals, TraceEvents actorType, Settings code, Agents code, ModelUsageStats consumer), `... types every status, mode, role, intent, reasonCode, actorType, scenario and code element with an enum type (F-02 AC-6)`, and five `... refers to agents from <X> by a to-one association to Agents (F-02 AC-6)`: all pass. Values match the spec table exactly: `db/types.cds:3-114`. `npm run lint:cds` (CDS-10 with the new `enumElements`) passes inside `npm run lint`. |
| AC-7 | pass | `... gives every decimal element of both namespaces precision 15 and scale 2 (F-02 AC-7)`, eleven `... types the amount <entity.element> as Decimal(15, 2) (F-02 AC-7)`, `... gives Proposals idempotencyKey, documentNumber, reasonCode and reasonText (F-02 AC-7, R5, R6)`, `... gives Runs the permission snapshot authSnapshot (F-02 AC-7, R9)`, `... links Signals.sourceCheck by a to-one association to ScheduledChecks (F-02 AC-7)`: pass. `db/schema.cds:32,81,84-92,136`; `db/sim-schema.cds:28,35,52,64,74-75`. |
| AC-8 | pass | `domain model labels (db/labels.cds) labels every non-technical element of the 15 domain entities with an i18n reference (F-02 AC-8)`, `... defines every label key in the model text file with a text-type comment above it (F-02 AC-8)`, `... keeps @title out of db/schema.cds, db/sim-schema.cds and the service models (F-02 AC-8)`: pass. `git grep -n "@title" -- srv db/schema.cds db/sim-schema.cds`: no output, exit 1. `npm run lint:i18n` and `npm run lint:cds` pass inside `npm run lint`. |
| AC-9 | pass | `WorkspaceService ... answers GET Runs with 200`, `... rejects POST on the read-only Proposals with a 4xx status`, `... lists exactly the entity sets of the contract in $metadata`; `GovernanceService ... answers GET Agents with 200`, `... answers GET ModelUsageStats with 200`, `... rejects POST on the read-only TraceEvents with a 4xx status`, `... lists exactly the entity sets of the contract in $metadata`; `DemoAdminService ... answers GET Settings with 200`, `... answers GET MappingEntries with 200`, `... lists exactly Settings and MappingEntries in $metadata` (all `(F-02 AC-9)`): pass. Manual run under `cds watch`: `POST /odata/v4/workspace/Proposals` answered `405`. Projections: `srv/workspace-service.cds:5-14`, `srv/governance-service.cds:5-8`, `srv/demo-admin-service.cds:5-6`. |
| AC-10 | pass | `DemoAdminService projections and seed (F-02) seeds exactly the five setting codes (F-02 AC-10)`, `... seeds the auto-post limit 25000.00 (F-02 AC-10, R1)`, `... seeds mode SIMULATED, scene 1 and scripted true (F-02 AC-10)`, `... seeds a customer rule naming both closing tasks of scene 4 (F-02 AC-10)`: pass. Under `cds watch`: `{"code":"AUTO_POST_LIMIT","value":"25000.00"}`. Seed `db/data/closeworkspace-Settings.csv:2-6`; the quoted values keep `"25000.00"`, `"true"`, `"1"` as strings (checked: the response returns `"25000.00"`, not a number). |
| AC-11 | pass | `GovernanceService ... seeds the five agents with the technical users of the architecture (F-02 AC-11)`, `... gives every agent purpose, owner, tools, autonomy rule, allowed actions and company codes (F-02 AC-11, R9)`, `... allows every agent company code 1010 (F-02 AC-11, R9)`, `... allows company code 1710 to the intercompany agent only (F-02 AC-11, R9)`, `... allows the closing advisor no posting or clearing action (F-02 AC-11, R9)`: pass. `db/data/closeworkspace-Agents.csv:2-6`. |
| AC-12 | pass | `seeded closing tasks (sim.ClosingTasks) seeds 42 closing tasks for company code 1010 in 10/2026`, `... leaves exactly 5 of the 42 tasks open`, `... gives every task an owner, an owner team and a sequence number`, `... points every predecessor to an existing task`, `... contains no dependency cycle` (all `(F-02 AC-12)`): pass. `db/data/sim-ClosingTasks.csv:2-43`, open rows 39-43. |
| AC-13 | pass | `... keeps Confirm inventory valuation open behind its open predecessor of another team (F-02 AC-13)`: pass. `db/data/sim-ClosingTasks.csv:39` (Logistics Accounting, open), `:40` (Inventory Accounting, open, predecessor row 39). |
| AC-14 | pass | `seeded receipts (sim.Receipts) seeds 8 goods-received-not-invoiced items in EUR for 1010 in 10/2026 (F-02 AC-14)`, `... puts 7 receipts at or below the limit and one at 48,200.00 (F-02 AC-14, R1)`, `... puts exactly one receipt at the limit of 25,000.00 (F-02 AC-14, R1)`, `... has no receipt of 12,400.00 before the scene 5 injection (F-02 AC-14)`: pass. `db/data/sim-Receipts.csv:2` (25000.00), `:9` (48200.00). |
| AC-15 | pass | `seeded accrual history (sim.AccrualHistoryEntries) gives the supplier of 48,200.00 three months 07 to 09/2026 averaging exactly 16,100.00`, `... puts 48,200.00 above twice the three-month average of 32,200.00`, `... keeps each of the other seven receipts at most twice its supplier average`, `... stores no average in the accrual history` (all `(F-02 AC-15, R13)`): pass. `db/data/sim-AccrualHistoryEntries.csv:23-25` (15300.00, 16100.00, 16900.00); `db/sim-schema.cds:31-37` has no average element. |
| AC-16 | pass | `seeded intercompany open items (sim.OpenItems) leaves exactly one unmatched intercompany item: a 1010 receivable of 3,150.00 (F-02 AC-16, R2)`, `... has no other intercompany difference (F-02 AC-16, R2)`: pass. `db/data/sim-OpenItems.csv:2-3` (matched pair 8400.00), `:4` (3150.00, partner 1710). |
| AC-17 | pass | `seeded bank line (sim.BankLines) seeds exactly one incoming payment`, `... matches no open item on amount and reference, so it cannot be auto-matched`, `... has exactly one open customer invoice in 1010 with its business partner and amount` (all `(F-02 AC-17, R10)`): pass. `db/data/sim-BankLines.csv:2` (DC03, 6480.00, TRF-77310); `db/data/sim-OpenItems.csv:5` (DC03, 6480.00, INV-90031) is the only item with that partner and amount. |
| AC-18 | pass | Seven tests `seeded runtime state for 10/2026 has no journal entry / run / Proposals / Handoffs / ScheduledChecks / Signals / ModelUsageStats row ... (F-02 AC-18)`: pass. No CSV exists for these entities (`ls db/data`). |
| AC-19 | pass | `storyline candidates for postings and clearings yields 8 accrual candidates, 1 intercompany correction and 1 clearing (F-02 AC-19)`, `... puts 8 of the 10 candidates within the automatic rules and holds 2 (F-02 AC-19, R1, R2, R10)`, `... reaches 11 postings and clearings, 9 without a decision, with the 12,400.00 receipt of scene 5 (F-02 AC-19)`: pass. Counting is test code only (`test/db/seed-data.test.ts:248-270`). |
| AC-20 | pass | `WorkspaceService projections and seed (F-02) seeds exactly two history runs`, `... as completed simulated close-status runs of company code 1010`, `... in two different periods before 10/2026`, `... gives each history run a goal text and starter M. Controller`, `... at least one USER and one ASSISTANT message`, `... plan steps that are all DONE`, `... gives each history run trace events` (all `(F-02 AC-20)`): pass. `db/data/closeworkspace-Runs.csv:2-3` (08/2026, 09/2026). |
| AC-21 | pass | `... seeds the 12 mapping entries with seqNo 1 to 12, part and counterpart (F-02 AC-21)`, `... gives every mapping entry a status text with successor and condition (F-02 AC-21)`: pass. Architecture 13 (`docs/architecture-spec.md:832-843`) has 12 rows; `db/data/closeworkspace-MappingEntries.csv:2-13` follows them in order, "As above" written out (rows 3-5, 9). |
| AC-22 | pass (two manual checks open) | `seed files (db/data) names every seed file <namespace>-<Entity>.csv (F-02 AC-22)`, `... heads every seed file with element names of its entity, keys included (F-02 AC-22)`, `... contains no e-mail address, password or client secret (F-02 AC-22, R8)`, `... names SAP or Joule only in counterpart and status text of the mapping entries (F-02 AC-22)`: pass. `git grep -n -i -E "joule\|\bsap\b" -- db/data`: 12 hits, all in `closeworkspace-MappingEntries.csv:2-13`; read: they occur only in the `counterpart` and `statusText` columns, none in `part`. `git grep -n -i -E "@[a-z0-9-]+\.[a-z]\|password\|clientsecret" -- db/data`: no output, exit 1. Names read in every seed file: persons are initial plus role ("M. Controller", "R. Close Lead", "G. Ledger Accountant", ...); partners are "Demo Supplier 01" to "08", "Demo Customer 01" to "03", "Demo Affiliate 1010/1710". Manual checks for a person: see Notes. |
| AC-23 | pass | `npx cds watch`: `loaded model from 8 file(s)`, `connect to db > sqlite { url: ':memory:' }`, 12 lines `> init from db\data\<file>.csv` (every seed file), `successfully deployed to in-memory database.`, `serving DemoAdminService`, `serving GovernanceService`, `serving WorkspaceService`, `server listening on { url: 'http://localhost:4004' }`, `launched in 4032 ms`; no error or warning line. `GET /`: `index 200`; the page links 26 entity sets: workspace 12, governance 12, demo-admin 2 (the lists of the plan's "Contract change"). `GET` workspace/Runs, governance/Agents, demo-admin/Settings with user `alice`: 200 each. Server stopped afterwards (PID ended, port 4004 free). |
| AC-24 | met, STATUS row pending | Branch `feature/20261204_02_domain-model` (GIT-02). `git log main..HEAD --format=%s`: `chore(lint): check intent and code elements for enum types`, `test(srv): allow 60 s for the in-process cap server to start`, `test(db): add failing tests for the f-02 domain model and seed`, `feat(db): add the f-02 domain model, enum types and sim model`, `feat(db): add labels, read projections and the f-02 seed data`; each full message piped to `node tools/lint/check-commit-msg.mjs -` exits 0 (negative check `bad subject` exits 1); longest subject 62 characters including newline. `docs/work/STATUS.md:14` shows `In progress` (uncommitted change); setting `Done` is the orchestrator's step after a passing verdict. |

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R1 | `seeds the auto-post limit 25000.00 (F-02 AC-10, R1)`, `puts 7 receipts at or below the limit and one at 48,200.00 (F-02 AC-14, R1)`, `puts exactly one receipt at the limit of 25,000.00 (F-02 AC-14, R1)` | yes: one receipt exactly 25,000.00 (seed data only; behaviour in F-04) | pass |
| R2 | `leaves exactly one unmatched intercompany item: a 1010 receivable of 3,150.00 (F-02 AC-16, R2)`, `has no other intercompany difference (F-02 AC-16, R2)` | n/a (data) | pass |
| R4, R13 | four tests `(F-02 AC-15, R13)` | no average stored; values are seed data, no model call exists | pass |
| R5, R6 | `gives Proposals idempotencyKey, documentNumber, reasonCode and reasonText (F-02 AC-7, R5, R6)` | n/a (model only; behaviour in F-04) | pass |
| R7 | none needed here (spec: model carries `FAILED` for steps and actions; `db/types.cds:45,51`) | n/a | n/a |
| R8 | `contains no e-mail address, password or client secret (F-02 AC-22, R8)` plus manual name check | n/a | pass (manual part open) |
| R9 | `gives Runs the permission snapshot authSnapshot (F-02 AC-7, R9)`, four `(F-02 AC-11, R9)` tests | 1710 only for the intercompany agent | pass |
| R10 | three `(F-02 AC-17, R10)` tests, `(F-02 AC-19, R1, R2, R10)` | exactly one match; no second item with partner and amount | pass |
| R3, R11, R12 | none (spec: no effect on this item) | n/a | n/a |

## Checks run

| Command | Result line |
|---|---|
| `node -v` | `v24.19.0` |
| `npm run lint` | nine steps `pass`, exit 0 |
| `npm run lint:selftest` | `self-test passed`, exit 0 |
| `npm test` | `Test Suites: 7 passed, 7 total`, `Tests: 113 passed, 113 total`, exit 0 |
| `npx jest --json` | 0 failed suites, 113 of 113 passed; names listed |
| `npx cds compile db --to csn` | 15 `closeworkspace` entities, 6 `sim` entities |
| `npx cds watch`, `GET /` | `server listening on { url: 'http://localhost:4004' }`, `index 200`, 26 entity sets |
| `git diff main --stat -- tools/lint` | `fixtures.mjs 4 +++-`, `standards.config.mjs 2 +-` (approved change only) |
| `git grep` AC-5 | round 1: 2 lines in `db/_i18n/i18n.properties` (133, 145); after the fix: no output, exit 1 |
| `npm run lint` (after fix round 1) | nine steps `pass`, exit 0 |
| `npm test` (after fix round 1) | `Test Suites: 7 passed, 7 total`, `Tests: 113 passed, 113 total`, exit 0 |
| `git grep "@title" -- srv db/schema.cds db/sim-schema.cds` | no output |
| `git grep` AC-22 brand | 12 hits, all `closeworkspace-MappingEntries.csv` |
| `git grep` AC-22 e-mail and credentials | no output |
| `check-commit-msg.mjs` over `main..HEAD` | 5 of 5 accepted |

## Scope and architecture

- Files changed outside the plan: `package.json` (`"testTimeout": 60000` in the jest block, commit `3f71b5f`). Not in the plan's task table, but a test-runner setting only: it raises the per-hook and per-test limit for the seven in-process CAP servers; it removes no test and loosens no assertion. `test/helpers/{model,odata,seed}.ts` are named in the plan's "Tests written". `docs/work/F-02/plan.md` and `spec.md` changes are the recorded user amendments (AC-21 12 rows, `TraceEvents.actionName`).
- Behaviour no criterion asks for: none. No TypeScript changed under `srv/`; handlers unchanged.
- Tests changed to fit the implementation: one change after the test commit `aa13b7e`: `test/workspace-service.test.ts:134,137,147` from 11 to 12 mapping entries. It follows the user's amendment of AC-21 (spec diff, architecture 13 has 12 rows), not the implementation.
- `TraceEvents.actionName` instead of `action` (`db/schema.cds:148`): recorded in the plan (line 64, user, 2026-12-04) and in commit `df15510`; no criterion names the element.
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: none. No model use, no `ModelPort`, no amount, account, document number or date from model output (R4, R13 not engaged beyond seed data).
- Non-negotiables: no SAP or Joule identity (brand words only in mapping counterpart and status text, describing SAP's offering); synthetic data only; no credentials (`.env`, `default-env.json`, `.cdsrc-private.json` not in the diff; credential grep empty); services keep `@requires: 'authenticated-user'`.

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|

None open. Finding 1 of the first round (AC-5 grep printed `db/_i18n/i18n.properties:133` and `:145`, owner backend-developer) is resolved by fix round 1; `git diff` shows only those two comment lines changed.

## Notes (not blocking)

- Manual checks for a person (AC-22): (1) read the name columns of all seed files and confirm none is a real person or company (verifier's reading: all are initial-plus-role names or "Demo ..." names); (2) read the 12 mapping rows and confirm "SAP" and "Joule" describe SAP's offering, never the prototype's identity (verifier's reading: `part` never contains them; `counterpart` and `statusText` name SAP offerings and successors).
- The fix of `db/_i18n/i18n.properties` is uncommitted at the time of verification; commit it with the rest of the work item.
- AC-24: the F-02 row in `docs/work/STATUS.md:14` reads `In progress` (uncommitted); the orchestrator sets `Done` after a PASS.
- The AC-9 read-only check applies to the explicitly exposed projections. In `GovernanceService` the composition children of `Runs` (`Messages`, `PlanSteps`, `Proposals`, ...) are auto-exposed; AC-9 allows them in the metadata and does not ask for a write test on them.
- The CSV quoting in `closeworkspace-Settings.csv:2,4-6` is needed so CAP keeps `25000.00`, `true` and `1` as strings; the response confirms `"value":"25000.00"`.
- On Windows the `cds watch` child process survives the shell; it was ended by PID.
