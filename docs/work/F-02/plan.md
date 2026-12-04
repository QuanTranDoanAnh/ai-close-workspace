---
id: F-02
branch: opened by /implement-intent, feature/<date>_<NN>_domain-model (spec and plan are on feature/20261204_01_f02-spec-and-plan)
parallel-safe: no
---

# Plan for F-02

## Approach

F-02 adds the persistence layer under `db/` (standards 2: `types.cds`, `schema.cds`, `labels.cds`, `sim-schema.cds`, `data/`, `_i18n/`) and fills the three empty F-01 services with read projections. It takes architecture 8 and 9, applies the corrections of `CLAUDE.md` and standards 14, and the answers to the ten open questions of the spec. There is no comparable feature in the code yet; the patterns are the standards example in section 4 (`ProposalStatus`, `Proposals : cuid, managed`, `currency : String(3)`), the good fixture of the lint self-test (`tools/lint/selftest/fixtures.mjs`: `Settings` keyed by `code`, `annotate ... with { code @title: '{i18n>setting.code}'; }`), and the F-01 service tests (`cds.test` on the project root, user `alice`). No TypeScript is added in `srv/`; the handler classes stay as they are. No policy or impact logic is written: the storyline values are checked by tests that read the seed, not by code in `srv/`.

Findings that shape the plan (checked against the kit scripts and with `cds compile` on a scratch model, not assumed):

- `check-cds-model.mjs` applies CDS-10 (`enumElements`) to every own definition, the `sim` entities included. The `sim` model therefore uses no element named `status`, `mode`, `role`, `intent`, `code` etc.; open and cleared states are Booleans (`isOpen`, `isCleared`). The only `sim` code element, `OpenItems.accountType`, gets an enum type.
- CAP auto-exposes composition targets, transitively. `@readonly entity Runs` in `GovernanceService` therefore also exposes `Messages`, `PlanSteps`, `Proposals`, `ProposalLines`, `EvidenceItems`, `AgentActions`, `ScheduledChecks`, `Signals`. AC-9 allows composition children; the exact lists are under "Contract change". An association to an entity that the service does not expose (for example `PlanSteps.agent` in `WorkspaceService`) keeps only its foreign key `agent_code`; this is intended.
- `cds.load` returns the model without generated foreign keys; `cds.compile.for.nodejs` adds `run_ID`, `agent_code` and copies the `@title` of the association onto them. Label tests therefore inspect the result of `cds.load`.
- `Currency` from `@sap/cds/common` (CDS-15, Should) would pull `sap.common.Currencies` into every service through `@cds.autoexpose` and break the exact entity-set lists of AC-9. The plan follows the standards example: `currency : String(3)`.
- `managed` supplies `createdAt` and `createdBy`, so `Messages.createdAt` and `ScheduledChecks.createdBy` of architecture 8 are dropped, not redefined.
- `tools/lint/selftest/fixtures.mjs` (good fixture) has `Settings.code : String(40)`. Adding `code` to `enumElements` makes `npm run lint:selftest` fail, which the pipeline (`.github/workflows/lint.yml`) runs before `npm run lint`. See decision 1.
- `.claude/hooks/roles.json` gives neither `test-author` nor `backend-developer` write access to `tools/lint/`. See decision 2.
- Architecture 13 puts "Joule Work" and "SAP standard" in the successor column, which answer 8 moves into `statusText`. AC-22 allows "SAP" and "Joule" only in the counterpart text. See decision 3.

## Contract change

### `db/types.cds` (namespace `closeworkspace`, all `String enum`, values UPPER_SNAKE_CASE)

| Type | Values | Used by |
|---|---|---|
| `RunStatus` | `PLANNING`, `RUNNING`, `WAITING_FOR_DECISION`, `COMPLETED`, `FAILED` | `Runs.status` |
| `RunMode` | `LIVE`, `SIMULATED` | `Runs.mode` |
| `RunScenario` | `CLOSE_STATUS` | `Runs.scenario` |
| `MessageRole` | `USER`, `ASSISTANT`, `SIGNAL` | `Messages.role` |
| `MessageIntent` | `START_CLOSE_RUN`, `ASK_BLOCKERS`, `EXPLAIN_PROPOSAL`, `SHOW_EVIDENCE`, `REQUEST_DECISION`, `SUMMARISE`, `SCHEDULE_CHECK`, `OUT_OF_SCOPE` | `Messages.intent` |
| `PlanStepStatus` | `NOT_STARTED`, `IN_PROGRESS`, `NEEDS_DECISION`, `HANDED_OVER`, `DONE`, `REJECTED_RETURNED`, `READY`, `FAILED` | `PlanSteps.status` |
| `AgentActionStatus` | `IN_PROGRESS`, `DONE`, `FAILED` | `AgentActions.status` |
| `ProposalStatus` | `PENDING`, `APPROVED`, `REJECTED`, `POSTED`, `REVERSED` | `Proposals.status` |
| `ProposalReasonCode` | `OVER_LIMIT`, `SECOND_COMPANY_CODE`, `NO_UNIQUE_MATCH` | `Proposals.reasonCode` |
| `HandoffStatus` | `OPEN`, `RESOLVED`, `NEEDS_DECISION` | `Handoffs.status` |
| `ScheduledCheckStatus` | `ACTIVE`, `CANCELLED`, `ENDED` | `ScheduledChecks.status` |
| `SignalStatus` | `NEW`, `SEEN` | `Signals.status` |
| `ActorType` | `AGENT`, `HUMAN`, `SCHEDULE` | `TraceEvents.actorType` |
| `SettingCode` | `AUTO_POST_LIMIT`, `CUSTOMER_RULE`, `MODE`, `SCRIPTED`, `SCENE` | `Settings.code` |
| `AgentCode` | `CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, `RECEIVABLES` | `Agents.code` |
| `ModelUsageConsumer` | `CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, `RECEIVABLES`, `CONVERSATION` | `ModelUsageStats.consumer` |
| `OpenItemAccountType` | `CUSTOMER`, `SUPPLIER` | `sim.OpenItems.accountType` |

### `db/schema.cds` (namespace `closeworkspace`, `using { cuid, managed } from '@sap/cds/common'`, types from `./types`)

All 13 business entities are `: cuid, managed`. `Agents` and `Settings` have a natural key and no aspect. "Assoc" means a managed to-one `Association to`.

| Entity | Elements |
|---|---|
| `Runs` | `title : String(120)`, `goalText : String(500)`, `scenario : RunScenario`, `companyCode : String(4)`, `fiscalPeriod : String(7)` (MM/YYYY), `mode : RunMode`, `status : RunStatus`, `startedBy : String(60)`, `authSnapshot : String(1000)`, `changeCounter : Integer default 0`, `postingsAuto : Integer default 0`, `postingsApproved : Integer default 0`, `blockersAtStart : Integer`, `blockersNow : Integer`, `closeReadyAt : Timestamp`; compositions `messages` (Messages), `steps` (PlanSteps), `proposals` (Proposals), `actions` (AgentActions), `checks` (ScheduledChecks), `signals` (Signals), `events` (TraceEvents), each `on <x>.run = $self` |
| `Messages` | `run : Assoc Runs`, `seqNo : Integer`, `role : MessageRole`, `text : String(2000)`, `intent : MessageIntent`, `proposal : Assoc Proposals`, `isQuickDecision : Boolean default false` |
| `PlanSteps` | `run : Assoc Runs`, `seqNo : Integer`, `title : String(80)`, `note : String(200)`, `agent : Assoc Agents`, `status : PlanStepStatus` |
| `AgentActions` | `run : Assoc Runs`, `step : Assoc PlanSteps`, `agent : Assoc Agents`, `text : String(300)`, `status : AgentActionStatus`, `occurredAt : Timestamp` |
| `Proposals` | `run : Assoc Runs`, `step : Assoc PlanSteps`, `title : String(120)`, `summary : String(500)`, `amount : Decimal(15, 2)`, `currency : String(3)`, `agent : Assoc Agents`, `reasonCode : ProposalReasonCode`, `reasonText : String(200)`, `effectOnResult : Decimal(15, 2)`, `blockersDelta : Integer`, `isAnomaly : Boolean default false`, `referenceAverage : Decimal(15, 2)`, `status : ProposalStatus`, `documentNumber : String(20)`, `idempotencyKey : String(80)`, `decidedBy : String(60)`, `decidedAt : Timestamp`; compositions `lines` (ProposalLines `on lines.proposal = $self`), `sources` (EvidenceItems `on sources.proposal = $self`) |
| `ProposalLines` | `proposal : Assoc Proposals`, `companyCode : String(4)`, `glAccount : String(10)`, `accountText : String(60)`, `debit : Decimal(15, 2)`, `credit : Decimal(15, 2)`, `currency : String(3)` (added: amounts carry a currency, spec Scope) |
| `EvidenceItems` | `proposal : Assoc Proposals`, `description : String(200)`, `reference : String(40)` |
| `Handoffs` | `run : Assoc Runs`, `fromAgent : Assoc Agents`, `toAgent : Assoc Agents`, `subject : String(200)`, `reference : String(40)`, `status : HandoffStatus` |
| `ScheduledChecks` | `run : Assoc Runs`, `step : Assoc PlanSteps`, `intervalMinutes : Integer`, `status : ScheduledCheckStatus`, `lastCheckedAt : Timestamp`, `nextDueAt : Timestamp`, `lastResult : String(200)` (`createdBy` from `managed`) |
| `Signals` | `run : Assoc Runs`, `sourceCheck : Assoc ScheduledChecks`, `text : String(300)`, `reference : String(40)`, `status : SignalStatus`, `occurredAt : Timestamp` |
| `TraceEvents` | `run : Assoc Runs`, `occurredAt : Timestamp`, `actor : String(60)`, `actorType : ActorType`, `action : String(40)`, `text : String(300)`, `reference : String(40)` |
| `Agents` | `key code : AgentCode`, `purpose : String(200)`, `owner : String(60)`, `tools : String(500)`, `autonomyRule : String(200)`, `technicalUser : String(40)`, `allowedActions : String(200)`, `companyCodes : String(100)` |
| `ModelUsageStats` | `run : Assoc Runs`, `consumer : ModelUsageConsumer`, `calls : Integer default 0`, `inputTokens : Integer default 0`, `outputTokens : Integer default 0` |
| `MappingEntries` | `seqNo : Integer`, `part : String(80)`, `counterpart : String(120)`, `statusText : String(200)` |
| `Settings` | `key code : SettingCode`, `value : String(1000)` |

`allowedActions` and `companyCodes` are comma-separated lists without spaces (`READ_CLOSING_TASKS`, `1010,1710`). Action codes used in the seed: `READ_CLOSING_TASKS`, `READ_RECEIPTS`, `READ_OPEN_ITEMS`, `READ_BANK_LINES`, `POST_JOURNAL_ENTRY`, `CLEAR_OPEN_ITEM`, `CREATE_HANDOFF`.

### `db/sim-schema.cds` (namespace `sim`, all `: cuid, managed`, no labels)

| Entity | Elements |
|---|---|
| `ClosingTasks` | `companyCode : String(4)`, `fiscalPeriod : String(7)`, `seqNo : Integer`, `title : String(120)`, `owner : String(60)`, `ownerTeam : String(60)`, `isOpen : Boolean default true`, `predecessor : Association to ClosingTasks` |
| `Receipts` | `companyCode : String(4)`, `fiscalPeriod : String(7)`, `purchaseOrder : String(10)`, `materialDocument : String(10)`, `postingDate : Date`, `supplier : String(10)`, `supplierName : String(80)`, `description : String(120)`, `glAccount : String(10)`, `offsetAccount : String(10)`, `amount : Decimal(15, 2)`, `currency : String(3)` |
| `AccrualHistoryEntries` | `companyCode : String(4)`, `fiscalPeriod : String(7)`, `supplier : String(10)`, `amount : Decimal(15, 2)`, `currency : String(3)` |
| `OpenItems` | `companyCode : String(4)`, `fiscalPeriod : String(7)`, `documentNumber : String(10)`, `postingDate : Date`, `dueDate : Date`, `accountType : closeworkspace.OpenItemAccountType`, `businessPartner : String(10)`, `businessPartnerName : String(80)`, `partnerCompanyCode : String(4)` (filled for intercompany items only), `reference : String(40)`, `glAccount : String(10)`, `amount : Decimal(15, 2)`, `currency : String(3)`, `isCleared : Boolean default false` |
| `BankLines` | `companyCode : String(4)`, `houseBank : String(5)`, `valueDate : Date`, `businessPartner : String(10)`, `payerName : String(80)`, `reference : String(40)`, `amount : Decimal(15, 2)` (positive = incoming), `currency : String(3)` |
| `JournalEntries` | `companyCode : String(4)`, `fiscalPeriod : String(7)`, `documentNumber : String(10)`, `postingDate : Date`, `glAccount : String(10)`, `debit : Decimal(15, 2)`, `credit : Decimal(15, 2)`, `currency : String(3)`, `reference : String(40)` |

Each row of `JournalEntries` is one line of a document (flat, grouped by `documentNumber`). Receipt history for the "since" parameter of architecture 5.3 uses `createdAt` from `managed`.

### `db/labels.cds` and `db/_i18n/i18n.properties`

`using { closeworkspace } from './schema';` and one `annotate closeworkspace.<Entity> with { <element> @title: '{i18n>key}'; ... }` per domain entity, for every element except `ID`, `createdAt`, `createdBy`, `modifiedAt`, `modifiedBy`, associations and compositions included. Keys: `<entity singular, lowerCamel>.<element>` (`run.goalText`, `planStep.status`, `modelUsage.calls`, `setting.value`, `mappingEntry.counterpart`); identical meanings may share one key under `common.` (`common.run`, `common.companyCode`, `common.currency`, `common.reference`). Every key has `#XFLD: <purpose>` on the line above. No `@title` in `schema.cds`, `sim-schema.cds` or `srv/`.

### Services (`@requires: 'authenticated-user'` from F-01 unchanged, no actions, handlers unchanged)

```cds
// srv/workspace-service.cds
using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service WorkspaceService {
  @readonly entity Runs            as projection on closeworkspace.Runs;
  @readonly entity Messages        as projection on closeworkspace.Messages;
  @readonly entity PlanSteps       as projection on closeworkspace.PlanSteps;
  @readonly entity AgentActions    as projection on closeworkspace.AgentActions;
  @readonly entity Proposals       as projection on closeworkspace.Proposals;
  @readonly entity Handoffs        as projection on closeworkspace.Handoffs;
  @readonly entity ScheduledChecks as projection on closeworkspace.ScheduledChecks;
  @readonly entity Signals         as projection on closeworkspace.Signals;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity MappingEntries  as projection on closeworkspace.MappingEntries;
}

// srv/governance-service.cds
@requires: 'authenticated-user'
service GovernanceService {
  @readonly entity Agents          as projection on closeworkspace.Agents;
  @readonly entity ModelUsageStats as projection on closeworkspace.ModelUsageStats;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity Runs            as projection on closeworkspace.Runs;
}

// srv/demo-admin-service.cds
@requires: 'authenticated-user'
service DemoAdminService {
  entity Settings       as projection on closeworkspace.Settings;
  entity MappingEntries as projection on closeworkspace.MappingEntries;
}
```

Entity sets in `$metadata` after auto-exposure (checked with `cds compile --to edmx` on a scratch model):

- `WorkspaceService` (12): `Runs`, `Messages`, `PlanSteps`, `AgentActions`, `Proposals`, `ProposalLines`, `EvidenceItems`, `Handoffs`, `ScheduledChecks`, `Signals`, `TraceEvents`, `MappingEntries`.
- `GovernanceService` (12): `Agents`, `ModelUsageStats`, `TraceEvents`, `Runs`, and the composition children of `Runs`: `Messages`, `PlanSteps`, `Proposals`, `ProposalLines`, `EvidenceItems`, `AgentActions`, `ScheduledChecks`, `Signals`.
- `DemoAdminService` (2): `Settings`, `MappingEntries`.

No `sim` entity in any service.

### Seed files (`db/data/`, header = element names incl. foreign keys such as `run_ID`, `agent_code`, `predecessor_ID`; delimiter `;`; fixed, valid UUIDs so references are stable)

| File | Rows | Content |
|---|---|---|
| `closeworkspace-Settings.csv` | 5 | `AUTO_POST_LIMIT`=`25000.00`; `MODE`=`SIMULATED`; `SCENE`=`1`; `SCRIPTED`=`true`; `CUSTOMER_RULE`= a plain-language rule that a closing task may not be completed while its predecessor is open, naming "Confirm inventory valuation" and "Post goods-in-transit adjustments" |
| `closeworkspace-Agents.csv` | 5 | `CLOSING_ADVISOR`/`AGENT_CLOSE_01`/`READ_CLOSING_TASKS`/`1010`; `ACCRUALS`/`AGENT_ACCR_01`/`READ_RECEIPTS,POST_JOURNAL_ENTRY`/`1010`; `INTERCOMPANY`/`AGENT_ICO_01`/`READ_OPEN_ITEMS,POST_JOURNAL_ENTRY`/`1010,1710`; `CASH_MATCHING`/`AGENT_CASH_01`/`READ_BANK_LINES,READ_OPEN_ITEMS,CREATE_HANDOFF`/`1010`; `RECEIVABLES`/`AGENT_AR_01`/`READ_OPEN_ITEMS,CLEAR_OPEN_ITEM`/`1010`. Purpose, tools and autonomy rule from architecture 5.3; owner a demo name (for example "F. Finance Lead") |
| `closeworkspace-MappingEntries.csv` | 11 | `seqNo` 1 to 11 in the order of architecture 13; `part`, `counterpart` as printed; `statusText` = `Successor: <intended successor>. Condition: <condition>.` with "As above" written out as the condition it refers to |
| `closeworkspace-Runs.csv` | 2 | Periods `08/2026` and `09/2026`, `COMPLETED`, `1010`, `SIMULATED`, `CLOSE_STATUS`, title, goal text ("Close August for company code 1010 and show me what is blocking", same for September), `startedBy` "M. Controller", `closeReadyAt`, `createdAt`/`modifiedAt` in the first days of the following month; key figures and `authSnapshot` left empty |
| `closeworkspace-Messages.csv` | at least 4 | Per run at least one `USER` message (`intent` `START_CLOSE_RUN`, the goal text) and one `ASSISTANT` reply |
| `closeworkspace-PlanSteps.csv` | 10 | Per run the five steps of INT-02 (read closing task list, post accruals, reconcile intercompany, match unapplied cash, summarise close status), `seqNo` 1 to 5, all `DONE`; `agent_code` `CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, empty for step 5 |
| `closeworkspace-TraceEvents.csv` | at least 4 | Per run at least the start by "M. Controller" (`HUMAN`) and one step completion by an agent technical user (`AGENT`) |
| `sim-ClosingTasks.csv` | 42 | Company code `1010`, period `10/2026`, `seqNo` 1 to 42, owner (demo name) and `ownerTeam` on every task; 37 with `isOpen=false`, exactly 5 open: "Post goods-in-transit adjustments" (team Logistics Accounting), "Confirm inventory valuation" (team Inventory Accounting, `predecessor` = the former), and three open tasks matching steps 2 to 4 (accruals, intercompany reconciliation, unapplied cash); `predecessor` forms a forest, no cycle |
| `sim-Receipts.csv` | 8 | `1010`, `10/2026`, EUR, eight distinct suppliers: `25000.00` (boundary), six other amounts below `25000.00` (none `12400.00`), and `48200.00` |
| `sim-AccrualHistoryEntries.csv` | 24 | Three rows per supplier for `07/2026`, `08/2026`, `09/2026`; supplier of `48200.00`: `15300.00`, `16100.00`, `16900.00` (mean `16100.00`); every other supplier's three amounts sum to at least 1.5 times its receipt amount (amount ≤ twice the average). No average stored |
| `sim-OpenItems.csv` | about 8 | Intercompany: one matched pair (1010 `CUSTOMER` with partner `1710`, 1710 `SUPPLIER` with partner `1010`, same reference, same amount) and one 1010 `CUSTOMER` item with partner `1710`, `3150.00`, no counterpart in 1710. Customers in 1010: the business partner of the bank line has two open invoices, exactly one with the bank line's amount and a different reference; further customers with other amounts |
| `sim-BankLines.csv` | 1 | One incoming payment in `1010` whose business partner and amount equal exactly one open customer invoice, and whose reference matches no open item |

No CSV for `Proposals`, `ProposalLines`, `EvidenceItems`, `AgentActions`, `Handoffs`, `ScheduledChecks`, `Signals`, `ModelUsageStats`, `sim.JournalEntries`. All names of suppliers, customers and people are visibly synthetic ("Demo Supplier 01", "Demo Customer 03", "M. Controller"); no e-mail address. "SAP" and "Joule" appear only in `MappingEntries` (decision 3).

### Lint kit (`tools/lint/standards.config.mjs`, approved under open question 2)

`enumElements: ['status', 'mode', 'role', 'actorType', 'reasonCode', 'intent', 'scenario', 'code']`. For the self-test consequence see decision 1.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | main session (decision 2) | Kit change approved under open question 2: in `enumElements` replace `messageIntent` by `intent` and add `code`. Then, per decision 1, the self-test fixture change. Run `npm run lint:selftest`. Separate commit `chore(lint): check intent and code elements for enum types`. | `tools/lint/standards.config.mjs` (and per decision 1 `tools/lint/selftest/fixtures.mjs`) | AC-1, AC-6 |
| 2 | test-author | Model tests of "Tests to write first" (AC-3 to AC-8). Fail now: no `db/` model. | `test/db/schema.test.ts`, `test/db/sim-schema.test.ts`, `test/db/labels.test.ts` | AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8 |
| 3 | test-author | Service tests of "Tests to write first" (AC-9, AC-10, AC-11, AC-20, AC-21), added to the F-01 files, F-01 tests unchanged. | `test/workspace-service.test.ts`, `test/governance-service.test.ts`, `test/demo-admin-service.test.ts` | AC-2, AC-9, AC-10, AC-11, AC-20, AC-21 |
| 4 | test-author | Seed storyline tests of "Tests to write first" (AC-12 to AC-19, AC-22), reading the in-memory database through `cds.test`. | `test/db/seed-data.test.ts` | AC-2, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-22 |
| 5 | backend-developer | Contract: `types.cds`, `schema.cds`, `sim-schema.cds` exactly as in "Contract change". | `db/types.cds`, `db/schema.cds`, `db/sim-schema.cds` | AC-3, AC-4, AC-5, AC-6, AC-7 |
| 6 | backend-developer | Labels: `labels.cds` and the model text file, one `#XFLD` comment per key. | `db/labels.cds`, `db/_i18n/i18n.properties` | AC-8 |
| 7 | backend-developer | Service projections exactly as in "Contract change"; handler `.ts` files unchanged. | `srv/workspace-service.cds`, `srv/governance-service.cds`, `srv/demo-admin-service.cds` | AC-4, AC-9 |
| 8 | backend-developer | Domain seed: settings, agents, mapping entries, the two history runs with messages, plan steps and trace events. | `db/data/closeworkspace-Settings.csv`, `closeworkspace-Agents.csv`, `closeworkspace-MappingEntries.csv`, `closeworkspace-Runs.csv`, `closeworkspace-Messages.csv`, `closeworkspace-PlanSteps.csv`, `closeworkspace-TraceEvents.csv` | AC-10, AC-11, AC-18, AC-20, AC-21, AC-22 |
| 9 | backend-developer | Simulated seed: closing tasks, receipts, accrual history, open items, bank line, with the values of "Seed files". | `db/data/sim-ClosingTasks.csv`, `sim-Receipts.csv`, `sim-AccrualHistoryEntries.csv`, `sim-OpenItems.csv`, `sim-BankLines.csv` | AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-22 |
| 10 | backend-developer | Gates and evidence: `npm run lint`, `npm run lint:selftest`, `npm test`, `npx cds watch` (index page lists the entity sets, log shows every seed file loaded), `git diff main --stat -- tools/lint`, the greps of AC-5 and AC-22, `git log main..HEAD --format=%s`, branch name. Record commands and output. Fix causes, never suppress. | `docs/work/F-02/verification.md` | AC-1, AC-2, AC-5, AC-8, AC-22, AC-23, AC-24 |
| 11 | backend-developer | Set the F-02 row in `docs/work/STATUS.md` to `Done` after verification passes, table format unchanged. | `docs/work/STATUS.md` | AC-24 |

Order: 1 and 2 to 4 in parallel (tests first), then 5, 6, 7, 8, 9 in sequence (each builds on the previous model), then 10, then 11. Commits per coherent step, for example `feat(db): add the domain model and enum types`, `feat(db): add labels for the domain model`, `feat(srv): expose the read projections`, `feat(db): seed the storyline data`. No UI task; no task runs in parallel with backend work.

## Tests to write first

All tests carry `(F-02 AC-n)` in the name. Model tests load the model with `cds.load([<root>/db, <root>/srv])` (no generated foreign keys); service and seed tests use `cds.test(<root>)` once per file with user `alice`. Amount comparisons in cents (integers) or as decimal strings, never as floats.

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-3 | `test/db/schema.test.ts` | Entity names in namespace `closeworkspace` equal exactly the 15 of the Scope list; `closeworkspace.AgentRegistry`, `.ModelUsage`, `.Config` are undefined. |
| AC-5 | `test/db/schema.test.ts` | `Messages.intent`, `Messages.isQuickDecision`, `Proposals.isAnomaly`, `Settings.code`, `Settings.value` exist; `messageIntent`, `quickDecision`, `anomaly`, `configKey`, `configValue` do not exist on any entity; the key element of `Agents` is `code`. |
| AC-6 | `test/db/schema.test.ts` | One test per row of the enum table in the spec: the element's `type` names a type whose `$location.file` is `db/types.cds` and whose `enum` keys equal the listed values exactly (set equality and count). One test: every element named `status`, `mode`, `role`, `intent`, `reasonCode`, `actorType`, `scenario`, `code` in the 15 entities resolves to an enum type. |
| AC-6 (agents) | `test/db/schema.test.ts` | `PlanSteps.agent`, `AgentActions.agent`, `Proposals.agent`, `Handoffs.fromAgent`, `Handoffs.toAgent` are to-one associations with target `closeworkspace.Agents`. |
| AC-7 | `test/db/schema.test.ts` | Every `cds.Decimal` element of both namespaces has precision 15 and scale 2, and the named amount elements are among them; `Proposals` has `idempotencyKey`, `documentNumber`, `reasonCode`, `reasonText`; `Runs` has `authSnapshot`; `Signals.sourceCheck` is a to-one association with target `closeworkspace.ScheduledChecks`. |
| AC-4 | `test/db/sim-schema.test.ts` | Entity names in namespace `sim` are exactly `ClosingTasks`, `Receipts`, `OpenItems`, `AccrualHistoryEntries`, `BankLines`, `JournalEntries`; no service entity is a projection on a `sim` entity. |
| AC-8 | `test/db/labels.test.ts` | Every element of the 15 entities except the five technical ones has `@title` matching `{i18n>key}`; each key exists in `db/_i18n/i18n.properties` with a line above it that starts with `#` and a text type from the kit list; `db/schema.cds` and every `srv/*.cds` contain no `@title`. |
| AC-9 | `test/workspace-service.test.ts`, `test/governance-service.test.ts`, `test/demo-admin-service.test.ts` | `GET` on `/odata/v4/workspace/Runs`, `/governance/Agents`, `/governance/ModelUsageStats`, `/demo-admin/Settings`, `/demo-admin/MappingEntries` answer 200; `POST /odata/v4/workspace/Proposals` and `POST /odata/v4/governance/TraceEvents` answer 4xx (status ≥ 400 and < 500); the `EntitySet` names in each `$metadata` equal the lists under "Contract change". |
| AC-10, R1 | `test/demo-admin-service.test.ts` | `Settings` has exactly the five codes; `AUTO_POST_LIMIT`=`25000.00`, `MODE`=`SIMULATED`, `SCENE`=`1`, `SCRIPTED`=`true`; `CUSTOMER_RULE` contains "Confirm inventory valuation" and "Post goods-in-transit adjustments". |
| AC-11, R9 | `test/governance-service.test.ts` | Five agents with the five technical users of architecture 5.3; each has non-empty purpose, owner, tools, autonomy rule, allowed actions, company codes; every `companyCodes` list contains `1010`; only `INTERCOMPANY` contains `1710`; `CLOSING_ADVISOR`'s `allowedActions` contains no entry with `POST` or `CLEAR`. |
| AC-20 | `test/workspace-service.test.ts` | `GET Runs?$orderby=modifiedAt desc&$expand=messages,steps,events` returns exactly 2 runs: `COMPLETED`, `1010`, `SIMULATED`, `CLOSE_STATUS`, two different periods before `10/2026`, non-empty `goalText`, `startedBy` "M. Controller", at least one `USER` and one `ASSISTANT` message, at least one step and all steps `DONE`, at least one trace event. |
| AC-21 | `test/workspace-service.test.ts` | `GET MappingEntries?$orderby=seqNo` returns 11 rows with `seqNo` 1 to 11, non-empty `part` and `counterpart`, and `statusText` matching `^Successor: .+\. Condition: .+\.$`. |
| AC-12 | `test/db/seed-data.test.ts` | 42 `sim.ClosingTasks` for `1010`; exactly 5 with `isOpen`; every task has owner, owner team and `seqNo`; every `predecessor_ID` points to an existing task; following predecessors from any task ends within 42 steps (no cycle). |
| AC-13 | `test/db/seed-data.test.ts` | "Confirm inventory valuation" is open; its predecessor is "Post goods-in-transit adjustments", open, with a different `ownerTeam`. |
| AC-14, R1 | `test/db/seed-data.test.ts` | 8 receipts for `1010`, `10/2026`, all EUR; 7 at or below `25000.00`, exactly one equal to `25000.00`, one equal to `48200.00`; none equal to `12400.00`. |
| AC-15, R13 | `test/db/seed-data.test.ts` | The supplier of `48200.00` has exactly three history rows for `07/2026`, `08/2026`, `09/2026`, sum `48300.00` (mean `16100.00`), and `48200.00` > `32200.00`; for each of the other seven receipts, 3 × amount ≤ 2 × the supplier's sum; `AccrualHistoryEntries` has no element named like an average. |
| AC-16, R2 | `test/db/seed-data.test.ts` | Pairing intercompany items of 1010 (partner 1710) and 1710 (partner 1010) by reference leaves exactly one unmatched item: a 1010 `CUSTOMER` item of `3150.00`; all other pairs have equal amounts. |
| AC-17, R10 | `test/db/seed-data.test.ts` | Exactly one bank line with a positive amount; no open item has its amount and reference; exactly one uncleared `CUSTOMER` item in 1010 (no partner company code) has its business partner and amount. |
| AC-18 | `test/db/seed-data.test.ts` | No `sim.JournalEntries` row for `10/2026`; no `Runs` row for `10/2026`; no `Proposals`, `Handoffs`, `ScheduledChecks`, `Signals`, `ModelUsageStats` row whose `run.fiscalPeriod` is `10/2026`. |
| AC-19 | `test/db/seed-data.test.ts` | From the seed (limit read from `Settings`): 8 accrual candidates, 7 within the limit and 1 above; 1 intercompany correction touching 1710 (held); 1 clearing with a unique match (automatic): 10 in total, 8 automatic, 2 held; plus the 12,400.00 receipt of scene 5 (below the limit): 11 and 9. The counting is test code only. |
| AC-22, R8 | `test/db/seed-data.test.ts` | Every file in `db/data/` matches `^(closeworkspace|sim)-[A-Z][A-Za-z]+\.csv$` and its header equals the element names (foreign keys included, from `cds.compile.for.nodejs`) of that entity; no file matches `@[a-z0-9-]+\.[a-z]`, `password` or `clientsecret` (case-insensitive); `joule` or `\bsap\b` (case-insensitive) occurs only in `closeworkspace-MappingEntries.csv`, in the columns allowed by decision 3. |

AC-1, AC-23 and AC-24 are commands (task 10). R1, R2, R8, R9, R10 and R13 appear in test names above where the seed prepares them; the behavioural tests of these rules arrive with F-04 and F-05 (spec, "Rules that apply").

## UI elements (UI work only)

None. F-02 creates no screen; FD-01 to FD-18 do not apply (spec).

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | Adding `code` to `enumElements` makes `npm run lint:selftest` fail: the good fixture in `tools/lint/selftest/fixtures.mjs` defines `Settings.code : String(40)`. The pipeline runs the self-test before `npm run lint`. Standards 13.4 also asks for a passing and a failing fixture case with every rule change. Answer 2 approved no other kit change. | (a) Also approve the fixture change: in the good fixture type `Settings.code` with an enum type (for example `type SettingCode : String enum { AUTO_POST_LIMIT; }`); optionally add a plain `code` element to the bad fixture. AC-1 then allows these lines too. (b) Add only `intent`, not `code`; the enum typing of `code` is guarded by the AC-6 test alone; AC-1's allowed diff shrinks accordingly. (c) Add both to `enumElements` and accept a failing self-test (not recommended). Recommended: (a). | (a) Approved: type `Settings.code` with an enum in the good fixture and add a plain `code` element to the bad fixture; AC-1 amended. (user, 2026-12-04) |
| 2 | Neither `test-author` nor `backend-developer` may write `tools/lint/` (`.claude/hooks/roles.json`). | (a) The main session makes the change of task 1; (b) the user makes it. Recommended: (a). | (a) The main session makes task 1. (user, 2026-12-04) |
| 3 | Answer 8 puts the intended successor into `statusText`; for 9 of the 11 rows of architecture 13 that is "Joule Work" or "SAP standard". AC-22 allows "SAP" and "Joule" only in the counterpart text. | (a) Amend AC-22: "SAP" and "Joule" occur only in `counterpart` and `statusText` of the mapping entries, both describing SAP's offering, never the prototype's identity; (b) keep AC-22 and phrase the successor without the names (for example "the standard counterpart above"), losing the information of architecture 13. Recommended: (a). | (a) AC-22 amended: `counterpart` and `statusText` of the mapping entries. (user, 2026-12-04) |

## Verification

Commands that prove the work: `npx jest test/db`, `npm test`, `npm run lint`, `npm run lint:selftest`, `npm run lint:cds`, `npm run lint:i18n`, `npx cds compile db --to csn`, `npx cds watch` (index page on `http://localhost:4004/`), `git diff main --stat -- tools/lint`, `git grep -n -E "messageIntent|quickDecision|configKey|configValue|\banomaly\b" -- db srv`, `git grep -n "@title" -- srv db/schema.cds`, `git grep -n -i -E "joule|\bsap\b" -- db/data`, `git grep -n -i -E "@[a-z0-9-]+\.[a-z]|password|clientsecret" -- db/data`, `git log main..HEAD --format=%s`.

## Tests written

<Filled in by test-author.>
