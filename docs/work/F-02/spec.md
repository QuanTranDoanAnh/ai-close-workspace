---
id: F-02
title: Domain model, enum types, labels and seed data, with the corrected names
priority: Must
status: approved
sources: architecture-spec 5.2, 5.3, 5.6, 7.4, 7.5, 7.6, 8, 9, 13, 14 (WP1); intent-spec 6, 9.2, 10 (R1, R2, R4, R8, R9, R10, R13), 11, 13, INT-10, INT-12, INT-13, INT-14, INT-16; development-standards 2, 3, 4, 5 (SRV-03, SRV-06), 8, 14; CLAUDE.md corrections to architecture v0.4
---

# F-02 Domain model, enum types, labels and seed data, with the corrected names

## Intent

The presenter wants every scene of the storyline ("Day 3 of month-end close", company code 1010, partner 1010/1710, period 10/2026) to work on the first run, from data that is visibly synthetic and always the same. The developer of every later work item wants one domain model with the names the development standards require, so that the policy engine, the agents, the conversation and the three apps all speak about the same runs, proposals, statuses and settings. This item delivers that model, its fixed code lists, its labels, the seed data of intent section 13, and the read projections of the three services. Nothing new is visible on a screen yet, but the service roots now answer with the seeded data.

## Scope

In scope:

- The domain model of architecture 8 in namespace `closeworkspace`, with the corrections of `CLAUDE.md` and standards 14 applied. Exactly these 15 entities: `Runs`, `Messages`, `PlanSteps`, `AgentActions`, `Proposals`, `ProposalLines`, `EvidenceItems`, `Handoffs`, `ScheduledChecks`, `Signals`, `TraceEvents`, `Agents` (was `AgentRegistry`), `ModelUsageStats` (was `ModelUsage`), `MappingEntries`, `Settings` (was `Config`).
- Element renames: `Messages.messageIntent` becomes `intent`, `Messages.quickDecision` becomes `isQuickDecision`, `Proposals.anomaly` becomes `isAnomaly`, `Config.configKey`/`configValue` become `Settings.code`/`value`. The key of `Agents` is `code`, typed with the enum `AgentCode`; `PlanSteps`, `AgentActions`, `Proposals` and `Handoffs` (`fromAgent`, `toAgent`) refer to agents by to-one associations to `Agents` (CDS-06; open question 3).
- Business entities use `cuid` and `managed` (CDS-12, CDS-15); `Agents` and `Settings` keep a natural key (code lists and settings). Amounts are `Decimal(15, 2)` with a currency.
- The model of simulated-mode data in namespace `sim`: closing tasks, receipts (goods received, not invoiced), open items, accrual history (`AccrualHistoryEntries`, open question 1), bank lines (`BankLines`, open question 5) and journal entries (architecture 5.6, 8). Their elements are whatever intent 13 and the agent tools of architecture 5.3 need; the plan names them.
- Enum types, one per code list, all values UPPER_SNAKE_CASE (CDS-10, CDS-11):

  | Element | Values |
  |---|---|
  | `Runs.status` | `PLANNING`, `RUNNING`, `WAITING_FOR_DECISION`, `COMPLETED`, `FAILED` |
  | `Runs.mode` | `LIVE`, `SIMULATED` |
  | `Runs.scenario` | `CLOSE_STATUS` |
  | `Messages.role` | `USER`, `ASSISTANT`, `SIGNAL` |
  | `Messages.intent` | `START_CLOSE_RUN`, `ASK_BLOCKERS`, `EXPLAIN_PROPOSAL`, `SHOW_EVIDENCE`, `REQUEST_DECISION`, `SUMMARISE`, `SCHEDULE_CHECK`, `OUT_OF_SCOPE` |
  | `PlanSteps.status` | `NOT_STARTED`, `IN_PROGRESS`, `NEEDS_DECISION`, `HANDED_OVER`, `DONE`, `REJECTED_RETURNED`, `READY`, `FAILED` (open question 4) |
  | `AgentActions.status` | `IN_PROGRESS`, `DONE`, `FAILED` (open question 4) |
  | `Proposals.status` | `PENDING`, `APPROVED`, `REJECTED`, `POSTED`, `REVERSED` |
  | `Proposals.reasonCode` | `OVER_LIMIT`, `SECOND_COMPANY_CODE`, `NO_UNIQUE_MATCH` |
  | `Handoffs.status` | `OPEN`, `RESOLVED`, `NEEDS_DECISION` |
  | `ScheduledChecks.status` | `ACTIVE`, `CANCELLED`, `ENDED` |
  | `Signals.status` | `NEW`, `SEEN` |
  | `TraceEvents.actorType` | `AGENT`, `HUMAN`, `SCHEDULE` |
  | `Settings.code` | `AUTO_POST_LIMIT`, `CUSTOMER_RULE`, `MODE`, `SCRIPTED`, `SCENE` (open question 6: no period or company code setting) |
  | `Agents.code` (`AgentCode`) | `CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, `RECEIVABLES` (open question 3) |
  | `ModelUsageStats.consumer` | `CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, `RECEIVABLES`, `CONVERSATION` (open question 3) |

- Labels for every element of the 15 domain entities (not for the `sim` entities, open question 9), defined once on the domain model with i18n text keys and text-type comments (CDS-16, SRV-06, I18N). Services and apps inherit them.
- Seed data per intent 13, for period 10/2026 and company code 1010, synthetic only (see the acceptance criteria for the values).
- The entity projections of architecture 9 with corrected names, without actions: `WorkspaceService` (read-only) `Runs`, `Messages`, `PlanSteps`, `AgentActions`, `Proposals`, `Handoffs`, `ScheduledChecks`, `Signals`, `TraceEvents`, `MappingEntries`; `GovernanceService` (read-only) `Agents`, `ModelUsageStats`, `TraceEvents`, `Runs`; `DemoAdminService` `Settings`, `MappingEntries`.

Out of scope (and the work item that covers it):

- Service actions (`sendMessage`, `approve`, `reject`, `reverse`, `reopen`, `summarise`, `scheduleCheck`, `cancelCheck`, `markSignalsSeen`, `resetDemo`, `setMode`, `setScripted`, `setScene`, `injectEvent`, `runChecksNow`): the intents that use them (INT-01, INT-04, INT-09, INT-10, INT-11, INT-13).
- Roles on services and actions (`Controller`, `Auditor`, `Viewer`, `DemoAdmin`); the services keep `authenticated-user` from F-01: F-08.
- Ports, simulated adapters reading the `sim` data, mock bank service: F-03.
- Policy engine, impact calculator (including the anomaly flag and the computed three-month average), trace writer, proposal lifecycle, idempotent posting: F-04.
- Orchestrator, model port, replay adapter, stored scripted responses: F-05.
- Status texts and semantic states of 9.2 shown on screen, app frame: F-06. UI annotations of the two Fiori elements apps: INT-15, INT-10.
- Reset to the seeded state and the "inject event" action that creates the 12,400.00 EUR goods receipt: INT-10, INT-13.
- Live adapters and live-mode data: F-09.

## Acceptance criteria

| ID | Given | When | Then |
|---|---|---|---|
| AC-1 | The F-02 branch | `npm run lint` is run | All nine steps pass with 0 errors and exit code 0. No suppression comment is added. `git diff main --stat -- tools/lint` prints nothing, or only the kit change the user approved under open question 2 (`enumElements`: `messageIntent` replaced by `intent`, `code` added) and the matching self-test fixture change (plan decision 1); `npm run lint:selftest` passes. |
| AC-2 | The F-02 branch | `npm test` is run | Jest reports 0 failed suites and exit code 0; the F-01 service root tests still pass; every test written for this item carries `(F-02 AC-n)` in its name. |
| AC-3 | The compiled model (`cds.load` on the project in a test, or `npx cds compile db --to csn`) | The entities of namespace `closeworkspace` are listed | Exactly the 15 entities of the scope list exist; `AgentRegistry`, `ModelUsage` and `Config` do not exist. |
| AC-4 | The compiled model | The entities of namespace `sim` are listed | Exactly six entities exist: closing tasks, receipts, open items, `AccrualHistoryEntries`, `BankLines`, journal entries. No `sim` entity is exposed by any service. |
| AC-5 | The compiled model and the source under `db/` and `srv/` | The elements are inspected and `git grep -n -E "messageIntent\|quickDecision\|configKey\|configValue\|\banomaly\b" -- db srv` is run | `Messages.intent`, `Messages.isQuickDecision`, `Proposals.isAnomaly`, `Settings.code`, `Settings.value` exist; the grep prints nothing; the key of `Agents` is not named `agent` (CDS-06). |
| AC-6 | The compiled model | Each element of the enum table in Scope is inspected | Each is typed with an enum type defined in the project's types file (not inline), and the enum's values are exactly those in the table, no more and no fewer. Every `status`, `mode`, `role`, `intent`, `reasonCode`, `actorType`, `scenario` and `code` element of the 15 entities is enum-typed. |
| AC-7 | The compiled model | `Proposals`, `ProposalLines`, `Runs`, `Signals` are inspected | Every amount element (`amount`, `effectOnResult`, `referenceAverage`, `debit`, `credit`, and the amounts of the `sim` entities) is `Decimal(15, 2)`; `Proposals` carries `idempotencyKey`, `documentNumber`, `reasonCode` and `reasonText` (needed by R5, R6); `Runs` carries `authSnapshot` (needed by R9); `Signals.sourceCheck` is a to-one association to `ScheduledChecks`. |
| AC-8 | The compiled model | Every element of the 15 `closeworkspace` entities except `ID`, `createdAt`, `createdBy`, `modifiedAt`, `modifiedBy` is inspected | Each has `@title` with an `{i18n>...}` reference whose key exists in the model's i18n file with a text-type comment; `git grep -n "@title" -- srv db/schema.cds` prints nothing (labels live once, in the labels file); `npm run lint:i18n` and `npm run lint:cds` pass. |
| AC-9 | The CAP server started through `cds.test` with the seed data, user `alice` | `GET /odata/v4/workspace/Runs`, `/odata/v4/governance/Agents`, `/odata/v4/governance/ModelUsageStats`, `/odata/v4/demo-admin/Settings`, `/odata/v4/demo-admin/MappingEntries` are called | Each answers HTTP 200. `POST /odata/v4/workspace/Proposals` and `POST /odata/v4/governance/TraceEvents` answer with a 4xx status (read-only projections); the `WorkspaceService` and `GovernanceService` metadata list exactly the entity sets of the Scope list (plus composition children such as `ProposalLines`, `EvidenceItems`). |
| AC-10 | The seeded server | `GET /odata/v4/demo-admin/Settings` is called | Exactly the five codes of the enum are returned; `AUTO_POST_LIMIT` has value `25000.00` (R1, 25,000.00 EUR), `MODE` has `SIMULATED`, `SCENE` has `1`, `CUSTOMER_RULE` holds a plain-language rule that names "Confirm inventory valuation" and "Post goods-in-transit adjustments", `SCRIPTED` has `true`. |
| AC-11 | The seeded server | `GET /odata/v4/governance/Agents` is called | Five rows: closing advisor `AGENT_CLOSE_01`, accruals `AGENT_ACCR_01`, intercompany `AGENT_ICO_01`, cash matching `AGENT_CASH_01`, receivables `AGENT_AR_01` (architecture 5.3), each with purpose, owner (a demo name), tools, autonomy rule, allowed actions and company codes. Every agent's company codes include `1010`; only the intercompany agent also has `1710`; the closing advisor's allowed actions contain no posting or clearing action (read-only). |
| AC-12 | The seeded `sim` closing tasks | They are counted in a test | 42 tasks for company code 1010, of which exactly 5 are open, each with owner and sequence; every dependency points to an existing task, and no dependency cycle exists. |
| AC-13 | The seeded `sim` closing tasks | The task "Confirm inventory valuation" is read | It is open; its predecessor "Post goods-in-transit adjustments" is also open and has an owner team different from that of "Confirm inventory valuation" (scene 4). |
| AC-14 | The seeded `sim` receipts | They are read for company code 1010, period 10/2026 | Exactly 8 goods-received-not-invoiced items in EUR: 7 with amount at or below 25,000.00 and 1 with amount 48,200.00 (above the limit, R1); none has amount 12,400.00 (the scene 5 receipt does not exist before injection). Exactly one of the seven is 25,000.00 (the R1 boundary, open question 7). |
| AC-15 | The seeded `sim` accrual history | The history of the supplier of the 48,200.00 EUR receipt is read | Exactly three monthly amounts, from the three periods before 10/2026, whose arithmetic mean is exactly 16,100.00 EUR, so 48,200.00 exceeds twice the average (32,200.00) (INT-14). For each of the other seven receipts, the amount is at most twice its supplier's three-month average, so only one anomaly can arise. No average is stored in the seed; it is computed in code later (R13). |
| AC-16 | The seeded `sim` open items | Intercompany items of 1010 and 1710 are compared | One receivable in 1010 with no matching payable in 1710, difference exactly 3,150.00 EUR; no other intercompany difference exists (scene 2, R2). |
| AC-17 | The seeded bank lines and `sim` open items | The incoming payments are read | Exactly one incoming payment does not match an open item on amount and reference (so the cash matching agent cannot auto-match it), and exactly one open customer invoice has the same business partner and the same amount (R10, scene 3). No second open item matches that business partner and amount. |
| AC-18 | The seeded `sim` journal entries and runtime entities | They are counted | No journal entry for period 10/2026 exists; no `Proposals`, `Handoffs`, `ScheduledChecks`, `Signals` or `ModelUsageStats` rows exist for a run of period 10/2026; no run of period 10/2026 exists. |
| AC-19 | The seed data of AC-14, AC-16 and AC-17 | The candidates for postings and clearings are counted in a test | 8 accrual candidates, 1 intercompany correction and 1 clearing: 10 in total, of which 8 fall within the automatic rules (7 at or below the limit, 1 unique match) and 2 must be held (48,200.00 over the limit, 3,150.00 touching 1710). With the 12,400.00 EUR receipt of scene 5 this yields the check value of intent 13: 11 postings and clearings, 9 without a human decision. |
| AC-20 | The seeded server | `GET /odata/v4/workspace/Runs?$orderby=modifiedAt desc` is called | Exactly two runs, both status `COMPLETED`, company code `1010`, mode `SIMULATED`, scenario `CLOSE_STATUS`, in two different periods earlier than 10/2026, each with a goal text, `startedBy` "M. Controller" and at least one `USER` and one `ASSISTANT` message, plan steps that are all `DONE`, and trace events (INT-11, INT-12, INT-15; open question 10). |
| AC-21 | The seeded server | `GET /odata/v4/workspace/MappingEntries?$orderby=seqNo` is called | One row per line of architecture 13 (12 rows, `seqNo` 1 to 12; corrected from 11 by the user, 2026-12-04) with part, counterpart and a status text that names the intended successor and the condition of that line (open question 8). |
| AC-22 | All seed files | `git grep -n -i -E "joule\|\bsap\b" -- db/data` and a search for e-mail addresses (`@[a-z0-9-]+\.[a-z]`), `password`, `clientsecret` are run | "SAP" and "Joule" occur only in the `counterpart` and `statusText` of the mapping entries, where they describe SAP's offering (plan decision 3, user, 2026-12-04), never as the prototype's identity (intent 11); no e-mail address, credential or real person or company name appears; person names are demo names such as "M. Controller" (R8). Every seed file is named `<namespace>-<Entity>.csv` with a header equal to the element names (FILE-07). |
| AC-23 | The installed project | `npx cds watch` is run and `http://localhost:4004/` is opened | The server starts without an error, loads every seed file into in-memory SQLite, and the index page lists the entity sets of the three services. |
| AC-24 | The feature branch and `docs/work/STATUS.md` | `git log main..HEAD --format=%s` and the F-02 row are read | Commit subjects follow GIT-01, the branch name follows GIT-02, and the F-02 row shows `Done` with the table format unchanged. |

## Rules that apply

| Rule | What it means for this work item |
|---|---|
| R1 | The limit 25,000.00 EUR is configuration (setting `AUTO_POST_LIMIT`), and the receipts split 7 at or below, 1 at 48,200.00 (AC-10, AC-14). |
| R2 | The intercompany difference touches 1710, so the seed guarantees one held proposal later (AC-16). |
| R4, R13 | Every amount, account number, document number and date of the storyline is seed data, so later code can pass it through; the three-month average is not stored but computed in code (AC-15). |
| R5, R6, R7 | No behaviour here; the model carries what they need: reason code and text, idempotency key and document number, a failed state for steps and actions (AC-7, open question 4). Tests for these rules arrive with F-04 and F-05. |
| R8 | Only demo user names as personal data (AC-22). |
| R9 | Agents carry allowed actions and company codes, runs carry the permission snapshot (AC-7, AC-11). |
| R10 | Exactly one open customer invoice with the bank line's business partner and amount (AC-17). |
| R3, R11, R12 | No effect on this item. |
| FD-01 to FD-18 | No screen is built. The enum values are the codes behind the status vocabulary of intent 9.2; their texts and semantic states belong to F-06. |
| CDS-01 to CDS-16, SRV-03, SRV-06, FILE-07, I18N | Names, enum types, keys, decimals, labels, seed file names. |
| Standards 14, CLAUDE.md corrections | Renamed entities and elements; every code element enum-typed; labels once on the domain model. |
| Intent 11 (branding, honesty) | Seed data is synthetic; no SAP or Joule name as the prototype's identity. |

## Demo check

Scene: none on screen yet; the data prepares scenes 1 to 6. The developer does: `npx cds watch`, then opens `/odata/v4/workspace/Runs`, `/odata/v4/governance/Agents` and `/odata/v4/demo-admin/Settings`. The developer sees: two completed runs of earlier periods for company code 1010, five agents with technical users `AGENT_CLOSE_01` to `AGENT_AR_01`, and the auto-post limit `25000.00`. A test shows the storyline values: 42 tasks with 5 open, 8 receipts with one of 48,200.00 EUR against a supplier average of 16,100.00 EUR, an intercompany difference of 3,150.00 EUR, one bank line with exactly one matching invoice.

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| 1 | The accrual history entity: "AccrualHistory" (architecture 5.6, 8) is not plural, so CDS-03 fails; `entityPluralExceptions` is empty and changing the kit needs approval. | (a) Rename to a plural noun, e.g. `sim.AccrualHistories` or `sim.AccrualHistoryEntries`; (b) keep `AccrualHistory` and the user approves adding it to `entityPluralExceptions`. | (a) `sim.AccrualHistoryEntries`. No kit exception. (user, 2026-12-04) |
| 2 | The kit's `enumElements` lists `messageIntent`, which no longer exists after the rename; `intent` and `code` (and any agent code) would then not be checked by CDS-10. Changing the list needs approval. | (a) User approves replacing `messageIntent` with `intent` and adding `code` in the kit settings; (b) leave the kit as is and cover the enum typing by the test of AC-6 only. | (a) Approved: replace `messageIntent` by `intent` and add `code` in `enumElements`. (user, 2026-12-04) |
| 3 | The agent identity: `AgentRegistry.agent` as key repeats the entity name (CDS-06), and `PlanSteps.agent`, `AgentActions.agent`, `Proposals.agent`, `Handoffs.fromAgent`/`toAgent`, `ModelUsageStats.consumer` are free strings. Is the agent a code list? | (a) Key `code` typed with an enum `AgentCode` (`CLOSING_ADVISOR`, `ACCRUALS`, `INTERCOMPANY`, `CASH_MATCHING`, `RECEIVABLES`), other elements become to-one associations to `Agents`; `consumer` gets its own enum with the five agents plus `CONVERSATION`; (b) key `code` enum-typed, other elements stay enum-typed codes without associations; (c) key `code` as a plain string, other elements plain strings (needs no enum, but contradicts "every code element uses an enum type"). | (a) Key `code` with enum `AgentCode`, associations to `Agents`, `consumer` enum with `CONVERSATION`. (user, 2026-12-04) |
| 4 | Status lists that are missing or inconsistent: architecture 7.5 gives no values for `AgentActions.status`; R7 and 7.6 say a failed tool call ends the step with `FAILED`, but the plan step list in 7.5 has no `FAILED`; intent 9.2 uses "Failed" for scheduled checks, while 7.5 has only `ACTIVE`, `CANCELLED`, `ENDED` and 7.6 says a failing check stays active. | (a) `AgentActions.status` = `IN_PROGRESS`, `DONE`, `FAILED`; add `FAILED` to the plan step status; scheduled checks unchanged (a failed check run is a trace event); (b) as (a) and also add `FAILED` to scheduled checks; (c) only what 7.5 lists, and the "failed" state lives on agent actions alone. | (a) `AgentActions.status` = `IN_PROGRESS`, `DONE`, `FAILED`; `FAILED` added to plan steps; scheduled checks unchanged. (user, 2026-12-04) |
| 5 | Where do bank statement lines live? Architecture 8 lists `sim.BankLines`, but 5.6 says `BankPort` uses the mock bank service in both modes, which is F-03. | (a) Seed `sim.BankLines` in F-02; the mock bank in F-03 serves this data; (b) no `sim.BankLines`; the bank line is seeded with the mock bank in F-03, and F-02 seeds only the matching open customer invoice (AC-4 then counts five `sim` entities, AC-17 moves partly to F-03). | (a) Seed `sim.BankLines` in F-02; the F-03 mock bank serves it. (user, 2026-12-04) |
| 6 | Settings: intent 6 says the seed takes the period as a parameter (default 10/2026), but the setting codes of architecture 8 have no period or company code; and the default of `SCRIPTED` is not stated. | (a) Add setting codes `FISCAL_PERIOD` (`10/2026`) and `COMPANY_CODE` (`1010`); seed rows are fixed to 10/2026 now and re-dated on reset in INT-10; (b) keep the five codes, fix the period at 10/2026 in the seed, and leave parameterisation to INT-10. For `SCRIPTED`: (i) `true` (safe stage default, local run uses the replay adapter per architecture 11); (ii) `false`. | (b) Keep the five codes, fix 10/2026 and 1010 in the seed, parameterisation in INT-10. `SCRIPTED` = (i) `true`. (user, 2026-12-04) |
| 7 | Should one of the seven receipts under the limit be exactly 25,000.00 EUR, so that the demo itself shows the "at or below" boundary of R1? Intent 13 says only "7 at or below the limit". | (a) Yes, exactly one of the seven is 25,000.00; (b) no, all seven strictly below 25,000.00; boundary values stay in F-04's test fixtures. | (a) Exactly one of the seven is 25,000.00. (user, 2026-12-04) |
| 8 | Mapping entries: architecture 13 has four columns (part, counterpart, intended successor, condition) but `MappingEntries` has three elements (`part`, `counterpart`, `statusText`); the seeded status text is not given ("maintained before each session"). | (a) Keep three elements; `statusText` seeded with successor and condition combined in one text; (b) add elements for successor and condition; seed `statusText` with a neutral placeholder to be maintained in Demo Administration; (c) keep three elements and seed only a placeholder status text. | (a) Three elements; `statusText` combines successor and condition. (user, 2026-12-04) |
| 9 | Do the 6 `sim` entities need labels too? CDS-16 and SRV-06 require labels only for elements exposed to Fiori elements apps, and the `sim` data is not exposed. | (a) No labels for `sim` (AC-8 covers the 15 domain entities only); (b) label them as well for consistency. | (a) No labels for `sim`. (user, 2026-12-04) |
| 10 | How deep are the two history runs seeded? INT-12 needs goal, company code, period, status and last change; INT-11 says the thread is shown when a run is reopened; INT-15 and scene 6 show trace events across runs. | (a) Runs with messages only; (b) runs with messages, plan steps all `DONE`, and their trace events, so that reopening a run and the governance trace both show content; (c) a full run including posted proposals, lines and evidence. | (b) Messages, plan steps all `DONE`, and trace events. (user, 2026-12-04) |
