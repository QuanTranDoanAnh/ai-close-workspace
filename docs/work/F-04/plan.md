---
id: F-04
branch: feature/20261205_01_policy-and-proposal-lifecycle
parallel-safe: no
---

# Plan for F-04

## Approach

F-04 adds the deterministic core of architecture 5.2 in two layers. The pure layer sits in `srv/policy/` (permission intersection R9, posting rules R1/R2/R5, clearing rule R10, decider and transition rules R3) and `srv/impact/` (effect on result, anomaly, blockers, key figures R13). It takes time, settings, agent data, snapshot and ledger candidates as parameters and imports nothing but port types (SRV-10, SRV-11). The CAP layer sits in `srv/orchestrator/`, the component that posts after approval in architecture 7.2. It holds the trace writer (the only insert into `TraceEvents`), the request entry points `requestPosting` and `requestClearing`, and the proposal lifecycle. It reads runs, agents and settings, calls the pure layer, then the `LedgerPort` of F-03 through `bindPorts(run.mode)`, and writes proposals, trace events and run figures. `WorkspaceService` gets the four decision actions of architecture 9 for role `Controller`, plus local mocked users (open question 1). The tests follow the F-03 pattern: `cds.test(ROOT)` once per file on in-memory SQLite with the seed, amounts in integer cents with `cents()`, and pure tests without mocks (TEST-06).

Findings that shape the plan (checked in the repository, not assumed):

- **Seeded action names.** The seeded `closeworkspace-TraceEvents.csv` already uses the action names `START_RUN` and `COMPLETE_STEP`. The new `TraceAction` enum must contain them, or the seed and `test/db/seed-data.test.ts` break (decision 3).
- **F-02 tests to update.** Two F-02 tests pin the current enum values exactly and must be updated: `test/db/schema.test.ts` (`ENUMS` for `Settings.code`, `CODE_ELEMENTS`) and `test/demo-admin-service.test.ts` (the exact list of setting keys). The cause is the new setting code (open question 7) and the new enum element (open question 12). The update is task 6 (decision 7).
- **Who changes the lint kit.** `tools/lint/standards.config.mjs` line 111 is the only kit line to change: add `'actionName'` to `enumElements`. No subagent has `tools/` in its write area (`.claude/hooks/roles.json`), so the main session makes this change (task 8, decision 6). The selftest fixtures contain no `actionName`, so `npm run lint:selftest` stays green.
- **Message file name.** FILE-06 (`check-files`) allows only `i18n.properties` and `i18n_<lang>.properties`, so CAP's default runtime bundle `messages.properties` cannot be used. Service texts go into `srv/_i18n/i18n.properties` (I18N-09). The orchestrator renders a text with the `i18n` bundle (`cds.i18n.bundle4('i18n')` or the equivalent; confirm with the `cds` MCP server). It passes the rendered text to `req.reject(status, text)` and stores it in `reasonText` or `TraceEvents.text`. No kit change and no deviation are needed. Texts must not contain `25000` or `25,000` (AC-7 grep).
- **No mocked users yet.** `package.json` has no `cds.requires.auth`, and the existing tests use CAP's default user `alice`. The new mocked users must be merged with the defaults, so that `alice` keeps working (confirm with the `cds` MCP server; F-01 to F-03 tests prove it).
- **The F-03 adapter's transaction.** `SimLedgerAdapter` posts in its own `cds.tx` and serialises writes, so a document exists once the port returns. Approval therefore writes `APPROVED` in its own committed transaction before the port call: a port failure must leave the proposal `APPROVED` (open question 4 (i)), and a request-level rollback would undo that. The action handler runs no query on `req`'s transaction itself. The developer verifies with a probe that in-memory SQLite accepts the nested root transactions.
- **Key lengths.** The idempotency key is `<runID>:<agentCode>:<reference>`. A run ID has 36 characters, the longest agent code 15, and the seed references at most 12 (`IC-2026-1002`), so every key fits `String(80)`. After a reversal the key becomes `<proposalID>:after:<documentNumber>` (53 characters). This gives a new key for each reversal, deterministically, without random numbers (open question 3).
- **Postings carry their own date.** Each receipt carries its own posting date (2026-10-02 to 2026-10-09), but the criteria post on 2026-10-31. The posting date is therefore a request field passed through unchanged (R4) and must be stored on the proposal for the posting after approval.

## Contract change

### `db/types.cds` (open questions 7 and 12; decision 3)

```cds
type SettingCode : String(30) enum {
  AUTO_POST_LIMIT;
  CUSTOMER_RULE;
  MODE;
  SCRIPTED;
  SCENE;
  PNL_ACCOUNT_RANGES;     // new: profit-and-loss account ranges for the effect on result (open question 7)
}

type TraceAction : String(30) enum {   // new (open question 12)
  START_RUN;              // already in the seed (F-02)
  COMPLETE_STEP;          // already in the seed (F-02)
  POSTED;
  CLEARED;
  APPROVAL_REQUESTED;
  APPROVED;
  REJECTED;
  REVERSED;
  REOPENED;
  PERMISSION_DENIED;
}
```

`SCHEDULED_CHECK` is added by INT-13. That is a model change only, because `actionName` is then already in `enumElements`.

### `db/schema.cds` (decisions 1 and 2)

```cds
using { ..., closeworkspace.TraceAction } from './types';

entity Proposals : cuid, managed {
  // ... F-02 elements unchanged ...
  postingDate      : Date;          // new: posting date of the request, used for the posting after approval (R4)
  reference        : String(40);    // new: source reference of the request (purchase order, intercompany reference, bank line); with run and agent it identifies a repeated request (R6)
}

entity ProposalLines : cuid, managed {
  // ... F-02 elements unchanged ...
  partnerCompanyCode : String(4);   // new: partner company code of an intercompany line; with companyCode it gives the company codes a proposal touches (R2, open questions 5 and 10)
}

entity TraceEvents : cuid, managed {
  run             : Association to Runs;
  occurredAt      : Timestamp;
  actor           : String(60);
  actorType       : ActorType;
  actionName      : TraceAction;    // changed: was String(40)
  text            : String(300);
  reference       : String(40);     // document number where one exists (INT-08)
  sourceReference : String(40);     // new: source of an agent action (receipt, bank line); finds a repeated automatic posting or clearing (R6)
}
```

`Proposals.idempotencyKey` (F-02) holds the posting key of a held request. Proposals never reach `REVERSED` (open question 3 (a)). The enum value stays, because the model is not trimmed.

### `db/labels.cds` and `db/_i18n/i18n.properties`

```cds
annotate closeworkspace.Proposals with {
  postingDate @title: '{i18n>proposal.postingDate}';
  reference   @title: '{i18n>common.reference}';
};
annotate closeworkspace.ProposalLines with {
  partnerCompanyCode @title: '{i18n>proposalLine.partnerCompanyCode}';
};
annotate closeworkspace.TraceEvents with {
  sourceReference @title: '{i18n>traceEvent.sourceReference}';
};
```

These are three new keys, each with an `#XFLD:` comment: `proposal.postingDate=Posting Date`, `proposalLine.partnerCompanyCode=Partner Company Code`, `traceEvent.sourceReference=Source Reference`.

### Seed `db/data/closeworkspace-Settings.csv`

One new row: `PNL_ACCOUNT_RANGES;"40000000-89999999"`. The format is comma-separated inclusive ranges `from-to` of 8-digit accounts. `51000000` is profit and loss; `21900000`, `12100000`, `14100000` and `21100000` are balance sheet.

### `srv/workspace-service.cds` (architecture 9; open question 1)

```cds
@requires: 'authenticated-user'
service WorkspaceService {
  // ... the ten @readonly projections unchanged ...
  @(requires: 'Controller') action approve(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reject(proposalID : UUID)  returns Proposals;
  @(requires: 'Controller') action reverse(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reopen(proposalID : UUID)  returns Proposals;
}
```

`GovernanceService` is unchanged. `TraceEvents` stays `@readonly` in both services (AC-33).

### Local users (`package.json`, section `cds.requires`; decision 5)

```json
"[development]": {
  "auth": {
    "kind": "mocked",
    "users": {
      "controller": { "password": "", "roles": ["Controller"], "attr": { "companyCode": ["1010", "1710"] } },
      "viewer": { "password": "", "roles": ["Viewer"] }
    }
  }
}
```

These users are merged with CAP's default users, so `alice` keeps working. The BTP roles and the security descriptor are F-08.

### Pure layer (`srv/policy/`, `srv/impact/`; imports only `srv/ports/` types and each other)

```ts
// srv/policy/amounts.ts
export function toCents(amount: string): number;          // '^-?\d+\.\d{2}$' only; throws Error otherwise
export function fromCents(cents: number): string;         // '-48200.00'
export function formatAmount(cents: number): string;      // '25,000.01' (fixed en grouping, no Intl)

// srv/policy/permission-check.ts  (R9; open question 10)
export type AgentAction = 'READ_CLOSING_TASKS' | 'READ_RECEIPTS' | 'POST_JOURNAL_ENTRY' | 'READ_OPEN_ITEMS'
  | 'READ_BANK_LINES' | 'CREATE_HANDOFF' | 'CLEAR_OPEN_ITEM';          // the allowedActions values of the Agents seed
export interface PermissionSnapshot { user: string; companyCodes: string[]; actions: AgentAction[] }
export interface AgentGrant { code: string; technicalUser: string; allowedActions: string; companyCodes: string } // Agents row, CSV strings
export interface TextRef { key: string; args: string[] }                // i18n key in srv/_i18n plus placeholders
export type PermissionResult = { allowed: true } | { allowed: false; side: 'AGENT' | 'USER'; text: TextRef };
export function snapshotForController(user: string, companyCodes: string[]): string;   // JSON with all seven actions (for F-05)
export function parsePermissionSnapshot(text: string | null | undefined): PermissionSnapshot | undefined;
export function checkPermission(input: { agent: AgentGrant; action: AgentAction; companyCodes: string[]; snapshot: string | null | undefined }): PermissionResult;
//   every company code must be allowed for the agent and in the snapshot; an empty or unreadable snapshot denies with side 'USER'

// srv/policy/posting-rules.ts  (R1, R2, R5; open questions 5, 6, 11)
export interface PostingLine { glAccount: string; debit: string; credit: string; partnerCompanyCode?: string }
export type PostingDecision =
  | { outcome: 'AUTO_POST' }
  | { outcome: 'HOLD_FOR_APPROVAL'; reasonCode: 'OVER_LIMIT' | 'SECOND_COMPANY_CODE'; text: TextRef };
export function parseAutoPostLimit(value: string | null | undefined): { ok: true; cents: number } | { ok: false; text: TextRef };
export function affectedCompanyCodes(companyCode: string, lines: PostingLine[]): string[];   // own plus partner codes, sorted, distinct
export function decidePosting(input: { companyCode: string; currency: string; lines: PostingLine[]; limitCents: number }):
  { ok: true; decision: PostingDecision } | { ok: false; text: TextRef };      // not EUR: refused (AC-8)
//   amount = sum of debits; R2 (>1 company code) holds whatever the amount; R1 and R2 together: SECOND_COMPANY_CODE, text names both

// srv/policy/clearing-rules.ts  (R10, R5)
export interface BankLineInput { reference: string; businessPartner: string; amount: string; currency: string; valueDate: string }
export type ClearingDecision =
  | { outcome: 'AUTO_CLEAR'; openItem: OpenItem }
  | { outcome: 'HOLD_FOR_APPROVAL'; reasonCode: 'NO_UNIQUE_MATCH'; text: TextRef };
export function decideClearing(line: BankLineInput, candidates: OpenItem[]): ClearingDecision;   // exactly one with same partner and amount

// srv/policy/decision-rules.ts  (R3, architecture 7.4 as amended by open questions 3, 4, 13)
export type DecisionAction = 'approve' | 'reject' | 'reverse' | 'reopen';
export interface Decider { id: string; isController: boolean; companyCodes: string[] }
export type DecisionCheck = { ok: true } | { ok: false; status: 403 | 409; text: TextRef };
export function checkDecider(input: { decider: Decider; proposalCompanyCodes: string[]; technicalUsers: string[] }): DecisionCheck;
export function checkTransition(input: { action: DecisionAction; status: string; reasonCode: string }): DecisionCheck | { ok: true; noOp: true };
//   approve: PENDING ok, APPROVED ok (retry), POSTED noOp, NO_UNIQUE_MATCH refused 409, else 409
//   reject: PENDING; reverse: POSTED; reopen: REJECTED; everything else 409

// srv/impact/impact-calculator.ts  (R13; open questions 7, 8, 9)
export function parseAccountRanges(value: string | null | undefined): { ok: true; ranges: [string, string][] } | { ok: false; text: TextRef };
export function effectOnResult(lines: PostingLine[], ranges: [string, string][]): string;   // credits minus debits on P&L lines, '0.00' if none
export function anomaly(amount: string, history: AccrualHistoryEntry[]): { isAnomaly: boolean; referenceAverage: string | null };
//   fewer than 3 entries: { false, null }; flagged when 3 * amount > 2 * sum (exact); average rounded half up to cents
export function blockersDelta(): number;                // -1: approving removes the pending proposal from the blockers (open question 8)

// srv/impact/key-figures.ts  (R13; intent 13 check value)
export interface KeyFigures { postingsAuto: number; postingsApproved: number; blockersNow: number; changeCounter: number }
export type KeyFigureEvent = 'AUTO_POSTED' | 'APPROVED_POSTED' | 'REVERSED' | 'STATE_CHANGED';   // a clearing counts as AUTO_POSTED
export function countBlockers(input: { pendingProposals: number; openHandoffs: number; openClosingTasks: number }): number;
export function nextKeyFigures(current: KeyFigures, event: KeyFigureEvent, blockersNow: number): KeyFigures;  // changeCounter + 1 on every event
```

### CAP layer (`srv/orchestrator/`)

```ts
// srv/orchestrator/request-error.ts
export class RequestError extends Error { readonly status: number; }      // message = rendered plain-language text

// srv/orchestrator/trace-writer.ts  (INT-08; the only file that writes TraceEvents)
export interface TraceInput { runId: string; occurredAt: string; actor: string; actorType: 'AGENT' | 'HUMAN';
  actionName: TraceAction; text: TextRef; reference?: string; sourceReference?: string }
export function writeTraceEvent(event: TraceInput): Promise<void>;                     // INSERT only
export function findAgentEvent(input: { runId: string; actor: string; actionName: 'POSTED' | 'CLEARED'; sourceReference: string }): Promise<string | undefined>;  // stored document number

// srv/orchestrator/posting-requests.ts  (the entry points F-05 wraps as the tools requestPosting and requestClearing)
export interface PostingRequest { runId: string; agentCode: string; companyCode: string; postingDate: string; reference: string;
  currency: string; supplier?: string; title: string; summary: string; sources: { description: string; reference: string }[]; lines: PostingLine[] }
export interface ClearingRequestInput { runId: string; agentCode: string; companyCode: string; bankLine: BankLineInput; title: string; summary: string }
export type RequestOutcome =
  | { kind: 'POSTED' | 'CLEARED'; documentNumber: string; isRepeat: boolean }
  | { kind: 'HELD'; proposalId: string; isRepeat: boolean }
  | { kind: 'DENIED'; text: string };
export function requestPosting(request: PostingRequest, now: string): Promise<RequestOutcome>;
export function requestClearing(request: ClearingRequestInput, now: string): Promise<RequestOutcome>;
//   order: read run, agent, settings -> permission (denied: PERMISSION_DENIED event, nothing else) -> settings and currency (refused: RequestError 400)
//   -> repeat check (proposal with run, agent, reference; or POSTED/CLEARED event with run, actor, sourceReference): return the stored result
//   -> decision -> auto: port call with key <runId>:<agentCode>:<reference> and postedBy = technical user; POSTED/CLEARED event; AUTO_POSTED
//                  held: impact (P&L ranges, listAccrualHistory(cc, supplier, period, 3), -1); PENDING proposal with lines, sources, key; APPROVAL_REQUESTED event
//   a port failure throws RequestError 502 with the cause; nothing recorded (R7)

// srv/orchestrator/proposal-lifecycle.ts  (architecture 7.4 as amended; R3, R6)
export function approveProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal>;
export function rejectProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal>;
export function reverseProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal>;
export function reopenProposal(proposalId: string, decider: Decider, now: string): Promise<Proposal>;
//   unknown ID: RequestError 404. approve: tx 1 sets PENDING -> APPROVED (conditional on status), decidedBy, decidedAt, writes APPROVED;
//   then port post under the agent's technical user with the proposal's key; tx 2 sets APPROVED -> POSTED (conditional on status),
//   documentNumber, POSTED event (agent, reference = number), APPROVED_POSTED. Only the winner of a conditional update writes events and figures.
//   reverse (sim): POSTED -> PENDING, documentNumber null, decidedBy/decidedAt null, key <proposalId>:after:<number>, REVERSED event (reference = old number), REVERSED.
//   reopen: REJECTED -> PENDING, REOPENED event.

// srv/orchestrator/run-figures.ts
export function applyKeyFigureEvent(runId: string, event: KeyFigureEvent): Promise<void>;   // recounts blockers (proposals, handoffs, ClosingTaskPort), nextKeyFigures, UPDATE Runs
```

`srv/workspace-service.ts` registers `on('approve' | 'reject' | 'reverse' | 'reopen')`. Each handler builds the `Decider` from `req.user` (`id`, `is('Controller')`, `attr.companyCode`), passes `new Date().toISOString()` as `now`, returns the proposal, and maps a `RequestError` to `req.reject(error.status, error.message)`. The service has no other logic.

### Service texts (`srv/_i18n/i18n.properties`, new; I18N-01, I18N-02, I18N-08)

Reason texts (`#XMSG`) name the rule and use placeholders:

- `reason.overLimit`: R1, amount and limit
- `reason.secondCompanyCode`: R2, company codes
- `reason.overLimitAndSecondCompanyCode`: R1 and R2
- `reason.noUniqueMatch`: R10, bank reference and number of candidates

Refusal texts (`#YMSG`):

- `permission.deniedAgent`: R9, agent side
- `permission.deniedUser`: R9, user side
- `permission.snapshotMissing`
- `setting.autoPostLimitInvalid`
- `setting.pnlAccountRangesInvalid`
- `posting.currencyNotSupported`
- `posting.portFailed`
- `proposal.notFound`
- `proposal.transitionRefused`
- `proposal.deciderNotHuman`: R3
- `proposal.deciderLacksCompanyCode`
- `proposal.noUniqueMatchNotApprovable`: open question 13

Trace texts (`#XMSG`), one per action name. Amounts are formatted with `formatAmount`.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | test-author | Pure policy tests of "Tests to write first". They fail now because `srv/policy/` does not exist. | `test/policy/permission-check.test.ts`, `test/policy/posting-rules.test.ts`, `test/policy/clearing-rules.test.ts`, `test/policy/decision-rules.test.ts` | AC-2, AC-4, AC-6, AC-8, AC-9, AC-10, AC-14, AC-15, AC-18, AC-25, AC-34 |
| 2 | test-author | Pure impact tests. | `test/impact/impact-calculator.test.ts`, `test/impact/key-figures.test.ts` | AC-2, AC-4, AC-16, AC-28, AC-29, AC-30, AC-31 |
| 3 | test-author | Request tests on `cds.test`, plus a shared helper: the test run 1010 10/2026 with the default snapshot, `NOW` = `2026-10-31T10:00:00Z`, `setSetting`, a posting request built from a `sim.Receipts` row, the controller `Decider`, and an `expectReasonsNameRules()` assertion (AC-34). | `test/orchestrator/posting-requests.test.ts`, `test/orchestrator/clearing-requests.test.ts`, `test/helpers/close-run.ts` | AC-2, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-15, AC-16, AC-17, AC-22, AC-34 |
| 4 | test-author | Lifecycle tests on `cds.test`, including the concurrent pair and the failing port (`jest.spyOn(SimLedgerAdapter.prototype, 'postJournalEntry')`). | `test/orchestrator/proposal-lifecycle.test.ts` | AC-2, AC-18, AC-20, AC-21, AC-23, AC-24, AC-25, AC-26, AC-27, AC-34 |
| 5 | test-author | End-to-end check value and trace tests; HTTP tests of the actions and of trace integrity. | `test/orchestrator/close-run-check.test.ts`, `test/orchestrator/trace-writer.test.ts`, `test/workspace-service-decisions.test.ts` | AC-2, AC-19, AC-20, AC-31, AC-32, AC-33 |
| 6 | test-author | Update the F-02 tests that pin the enum values and setting keys: `SettingCode` gains `PNL_ACCOUNT_RANGES`, `TraceEvents.actionName` is added to `ENUMS` with the `TraceAction` values and to `CODE_ELEMENTS`, and the setting key list gains `PNL_ACCOUNT_RANGES` (decision 7). | `test/db/schema.test.ts`, `test/demo-admin-service.test.ts` | AC-2 |
| 7 | backend-developer | Contract: `db/types.cds`, `db/schema.cds`, `db/labels.cds`, `db/_i18n/i18n.properties`, the `Settings` seed row, the four actions in `srv/workspace-service.cds`, the mocked users in `package.json`, and `srv/_i18n/i18n.properties` with all keys. Check with `npx cds compile srv --to csn`, `npm run lint:cds`, `npm run lint:i18n` and `npx jest test/db`. | files named | AC-1, AC-19, AC-33 |
| 8 | main session | Lint kit change approved in open question 12: add `'actionName'` to `enumElements` in `tools/lint/standards.config.mjs`. Change no other line. After task 7, run `npm run lint:cds` and `npm run lint:selftest`. Commit it separately. | `tools/lint/standards.config.mjs` | AC-1 |
| 9 | backend-developer | The pure policy modules exactly as in "Contract change". Use integer cents and fixed en amount formatting; no CAP, no clock, no `Intl`. | `srv/policy/amounts.ts`, `srv/policy/permission-check.ts`, `srv/policy/posting-rules.ts`, `srv/policy/clearing-rules.ts`, `srv/policy/decision-rules.ts` | AC-3, AC-4, AC-6, AC-8, AC-9, AC-10, AC-14, AC-15, AC-18, AC-25 |
| 10 | backend-developer | The pure impact modules. | `srv/impact/impact-calculator.ts`, `srv/impact/key-figures.ts` | AC-3, AC-4, AC-16, AC-28, AC-29, AC-30 |
| 11 | backend-developer | The CAP support modules: the trace writer (insert and repeat lookup only), `RequestError`, text rendering through the `i18n` bundle (confirm the API with the `cds` MCP server), and the run figures with the blocker recount. | `srv/orchestrator/trace-writer.ts`, `srv/orchestrator/request-error.ts`, `srv/orchestrator/texts.ts`, `srv/orchestrator/run-figures.ts` | AC-32, AC-33 |
| 12 | backend-developer | `requestPosting` and `requestClearing` in the order of the contract. Candidates come from `listOpenItems(companyCode, 'CUSTOMER', { businessPartner, amount })` at decision time. | `srv/orchestrator/posting-requests.ts` | AC-5 to AC-17, AC-22, AC-31, AC-34 |
| 13 | backend-developer | The proposal lifecycle with conditional status updates, `APPROVED` committed before the port call, and the transitions of the contract. | `srv/orchestrator/proposal-lifecycle.ts` | AC-18, AC-20, AC-21, AC-23 to AC-27 |
| 14 | backend-developer | The action handlers in `WorkspaceService`, delegating to task 13 (no logic in the handler). | `srv/workspace-service.ts` | AC-19, AC-20 |
| 15 | backend-developer | Gates and evidence. Run `npm run lint`, `npm test`, `git diff main --stat -- tools/lint` (expect only `standards.config.mjs`, one line), and the greps of AC-3, AC-7, AC-33 and AC-35. Read `git log main..HEAD --format=%s` and the branch name. Fix causes; never suppress a finding. | `docs/work/F-04/verification.md` | AC-1, AC-2, AC-3, AC-7, AC-33, AC-35, AC-36 |
| 16 | backend-developer | Set the F-04 row in `docs/work/STATUS.md` to `Done` after verification passes. Keep the table format. | `docs/work/STATUS.md` | AC-36 |

Every criterion from AC-1 to AC-36 is covered by at least one task.

Order:

1. Tasks 1 to 6 run first and in parallel. They are the tests, and they share no file.
2. Then task 7, then task 8 (the kit change needs the enum in the model).
3. Then tasks 9 and 10 in parallel (no shared file).
4. Then task 11, then 12, then 13, then 14, 15 and 16.

Suggested commits:

- `test(policy): add failing tests for the f-04 policy core`
- `feat(db): add trace actions, p&l ranges and proposal references`
- `chore(lint): check actionName as an enum element`
- `feat(policy): add permission, posting and clearing rules`
- `feat(impact): compute effect on result, anomaly and key figures`
- `feat(srv): add trace writer, posting requests and proposal lifecycle`

The branch is opened as `feature/20261205_01_policy-and-proposal-lifecycle`. There is no UI task.

## Tests to write first

Every test name carries `(F-04 AC-n[, Rn])`. Rules: R1 for AC-5 to AC-8 and AC-16; R2 for AC-9 and AC-10; R3 for AC-18 to AC-20; R4 for AC-31; R5 for AC-6, AC-9, AC-12 and AC-34; R6 for AC-17 and AC-21 to AC-23; R7 for AC-22 and AC-23; R9 for AC-14 and AC-15; R10 for AC-11 to AC-13; R13 for AC-16 and AC-28 to AC-31.

Other conventions:

- Amounts are compared with `cents()` or as exact strings, never as floats.
- Time is always `NOW` = `2026-10-31T10:00:00Z`, and the posting date is `2026-10-31`.
- Pure tests use no mocks and no CAP (TEST-06). DB tests use `cds.test(ROOT)` once per file (TEST-04).
- Each DB file ends with an AC-34 test over all proposals it created.

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-4 | `test/policy/posting-rules.test.ts`, `test/impact/impact-calculator.test.ts` | `decidePosting` and `effectOnResult` / `anomaly` for the 48,200.00 request, each called twice, give results that are `toStrictEqual`. |
| AC-5, AC-6, R1, R5 | `test/policy/posting-rules.test.ts` | `25000.00` against the limit 2,500,000 cents gives `AUTO_POST`. `25000.01` gives `HOLD_FOR_APPROVAL` with `OVER_LIMIT`, text key `reason.overLimit` and args `25,000.01` and `25,000.00`. |
| AC-8 | `test/policy/posting-rules.test.ts` | `parseAutoPostLimit` of `undefined`, `''`, `'abc'` and `'-1.00'` each gives `ok: false` with key `setting.autoPostLimitInvalid`. `decidePosting` with currency `USD` gives `ok: false` with `posting.currencyNotSupported`. |
| AC-9, AC-10, R2 | `test/policy/posting-rules.test.ts` | A 3,150.00 request with a line partner `1710` gives `affectedCompanyCodes` `['1010','1710']` and `SECOND_COMPANY_CODE`. 30,000.00 touching both gives `SECOND_COMPANY_CODE` with key `reason.overLimitAndSecondCompanyCode`. |
| R10 | `test/policy/clearing-rules.test.ts` | One candidate `DC03` `6480.00` gives `AUTO_CLEAR` with that item. Two candidates, zero candidates, and a candidate with another partner each give `NO_UNIQUE_MATCH` with `reason.noUniqueMatch`. |
| AC-14, R9 | `test/policy/permission-check.test.ts` | With the five `Agents` seed rows and a snapshot of `snapshotForController('controller', ['1010','1710'])`, the five cases of AC-14 give allowed, denied `AGENT`, denied `AGENT`, allowed, denied `USER`. Every denial key names R9 and the side. |
| AC-15, R9 | `test/policy/permission-check.test.ts` | Snapshot `''`, `null`, `'{'` and `'{"user":"x"}'` each give a denial with side `USER` and `permission.snapshotMissing`, for every agent and action. |
| AC-18, R3 | `test/policy/decision-rules.test.ts` | `checkDecider` with id `AGENT_ACCR_01` (or `AGENT_ICO_01`), `isController: true`, gives 403 with `proposal.deciderNotHuman`. A non-Controller gives 403. Controller with `['1010']` on a proposal touching `1010` and `1710` gives 403 with `proposal.deciderLacksCompanyCode`. |
| AC-25 | `test/policy/decision-rules.test.ts` | Approve on `REJECTED`, reject on `POSTED`, reverse on `PENDING`, reopen on `PENDING` and on `POSTED`: each 409. Approve on `POSTED` gives `noOp`. Approve with `NO_UNIQUE_MATCH` gives 409 with `proposal.noUniqueMatchNotApprovable`. |
| AC-28, R13 | `test/impact/impact-calculator.test.ts` | `DS08` history (15,300.00, 16,100.00, 16,900.00): 32,200.00 not flagged, 32,200.01 flagged, 48,200.00 flagged, average `16100.00` each. The seven other seed receipts against their own seeded history: none flagged. `DS01` average `24733.33`. |
| AC-29 | `test/impact/impact-calculator.test.ts` | Two history entries and 48,200.00 give `{ isAnomaly: false, referenceAverage: null }`. |
| AC-30, AC-16 | `test/impact/impact-calculator.test.ts` | With the ranges `40000000-89999999`, lines `21900000`/`12100000` give `0.00`; the 48,200.00 accrual gives `-48200.00`. `parseAccountRanges` of `''` and `'abc'` gives `ok: false`. `blockersDelta()` is `-1`. |
| AC-31, R13 | `test/impact/key-figures.test.ts` | Nine `AUTO_POSTED` and two `APPROVED_POSTED` events from zero give 9 and 2. `REVERSED` decrements `postingsApproved`. Every event raises `changeCounter` by 1. `countBlockers` sums its three inputs. |
| AC-5, R1 | `test/orchestrator/posting-requests.test.ts` | Receipt `4500001001` returns `POSTED` `0100000001`: 2 `sim.JournalEntries` rows with `postedBy` `AGENT_ACCR_01`, no proposal, one `POSTED` event with reference `0100000001`. |
| AC-6, R1, R5 | same | 25,000.01: `HELD`, one `PENDING` proposal `OVER_LIMIT`, reason text contains `R1`, `25,000.01` and `25,000.00`, no journal row. |
| AC-7, R1 | same | `Settings` `AUTO_POST_LIMIT` updated to `50000.00`: receipt `4500001008` returns `POSTED`. |
| AC-8 | same | Limit missing, `''`, `abc`, `-5.00`, and a USD request: each rejects with `RequestError` whose message names `AUTO_POST_LIMIT` or the currency. Journal, proposals, trace and run figures are unchanged. |
| AC-9, AC-10, R2 | same | The intercompany 3,150.00 request (`IC-2026-1002`, lines in 1010 with partner `1710`) gives `HELD` `SECOND_COMPANY_CODE`, text `R2`, nothing posted. 30,000.00 gives exactly one proposal, code `SECOND_COMPANY_CODE`, text names R1 and R2. |
| AC-15, R9 | same | A run with `authSnapshot` `''`: the accruals request of 4,800.00 returns `DENIED`. The journal is unchanged, there is no proposal, and there is exactly one event `PERMISSION_DENIED`, actor `AGENT_ACCR_01`, `AGENT`. |
| AC-16, R1, R5, R13 | same | The 8 seed receipts in seed order give `0100000001` to `0100000007` (14 rows, poster `AGENT_ACCR_01`). There is one proposal with all values listed in AC-16, including key non-empty, lines and sources. `postingsAuto` = 7. There are 7 `POSTED` and 1 `APPROVAL_REQUESTED` events, all `AGENT_ACCR_01` / `AGENT`. |
| AC-17, R6 | same | The 8 requests repeated: every outcome has `isRepeat: true`. Journal rows, proposals, events and `postingsAuto` are unchanged. |
| AC-22, R6, R7 | same | `postJournalEntry` spied to reject once: receipt `4500001002` rejects with a plain-language message. No row, no `POSTED` event, `postingsAuto` unchanged. The repeat posts exactly one document. |
| AC-11, R10 | `test/orchestrator/clearing-requests.test.ts` | `TRF-77310` for `DC03` 6,480.00 returns `CLEARED` `1400000001`. `9000000931` is no longer in `listOpenItems` and `9000001032` is. There is one `CLEARED` event by `AGENT_AR_01` with reference `1400000001`. A repeat returns `isRepeat: true` with no new event. |
| AC-12, AC-13, R10, R5 | same | With a second `DC03` 6,480.00 item inserted: `HELD` `NO_UNIQUE_MATCH`, text `R10`, both items open, no clearing number. A 6,480.01 line: `HELD` `NO_UNIQUE_MATCH`, nothing cleared. |
| AC-18, R3 | `test/orchestrator/proposal-lifecycle.test.ts` | `approveProposal` with deciders `AGENT_ACCR_01` and `AGENT_ICO_01` (Controller role, 1010 and 1710) rejects with status 403. The proposal stays `PENDING`. |
| AC-20, R3 | same | The controller approves at `NOW`: status `POSTED`, `0100000008`, `decidedBy` `controller`, `decidedAt` `NOW`. Both journal rows carry poster `AGENT_ACCR_01`. Events in order: `APPROVED` (`controller`, `HUMAN`), then `POSTED` (`AGENT_ACCR_01`, `AGENT`, `0100000008`). `postingsApproved` = 1 and `changeCounter` has increased. |
| AC-21, R6 | same | A second approve returns the proposal unchanged, still 2 rows, the same number of events, `postingsApproved` 1. Two `approveProposal` calls on a fresh proposal through `Promise.all` give exactly one new document number, one `POSTED` event and one increment. |
| AC-23, R6, R7 | same | With the port spied to reject once: approve rejects. The proposal is `APPROVED` with no document number, there is no `POSTED` event, and there is one `APPROVED` event. The second approve posts exactly one document, with no second `APPROVED` event. |
| AC-24 | same | Reject: `REJECTED`, `decidedBy` and `decidedAt` set, no journal row, `REJECTED` event `HUMAN`. |
| AC-25 | same | Each refused transition rejects with 409, and an unknown ID with 404. Status, events and figures are unchanged. |
| AC-26 | same | Reverse of the posted proposal: `PENDING`, `documentNumber` null, a key different from before, a `REVERSED` event with reference `0100000008`, `postingsApproved` 0. The next approve gives `0100000009`. |
| AC-27 | same | Reopen of the rejected proposal: `PENDING` and a `REOPENED` event `HUMAN`. The next approve posts exactly one document. |
| AC-31, R4, R13 | `test/orchestrator/close-run-check.test.ts` | The sequence of AC-31 (8 receipts, the IC correction, `TRF-77310`, an inserted 12,400.00 receipt), then the controller approves both proposals. Result: `postingsAuto` 9, `postingsApproved` 2, exactly 10 distinct journal document numbers and 1 clearing number. Each journal row's amount, account, date and company code equals its request line. |
| AC-32 | same | Every event of the run has `occurredAt`, `actor`, `actorType`, `actionName`. `POSTED`/`CLEARED` events have a reference. Agent actions (`POSTED`, `CLEARED`, `APPROVAL_REQUESTED`) have actor type `AGENT` and an actor among the technical users. `APPROVED` has `HUMAN`. |
| AC-33 | `test/orchestrator/trace-writer.test.ts`, `test/workspace-service-decisions.test.ts` | `writeTraceEvent` inserts exactly one row. `PATCH` and `DELETE` on `/odata/v4/workspace/TraceEvents(<id>)` and `/odata/v4/governance/TraceEvents(<id>)` as `alice` answer 4xx, and the row is unchanged. |
| AC-19, R3 | `test/workspace-service-decisions.test.ts` | `POST /odata/v4/workspace/approve` with `{ proposalID }`: without credentials 401, as `viewer` 403. The proposal stays `PENDING`. As `controller`, a fresh proposal answers 200 with status `POSTED`. |
| AC-34, R5 | every DB file of tasks 3 to 5 | Every proposal has a non-empty `reasonCode` and `reasonText`. The text contains `R1` (for `OVER_LIMIT`), `R2` (for `SECOND_COMPANY_CODE`) or `R10` (for `NO_UNIQUE_MATCH`). |

AC-1, AC-3, AC-7 (grep part), AC-33 (grep part), AC-35 and AC-36 are commands (task 15). R8, R11 and R12 have no behaviour in this item.

## UI elements (UI work only)

None. F-04 creates no screen; FD-01 to FD-18 do not apply.

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | Telling a repeated automatic posting or clearing from a new one (R6, AC-17). For postings the F-03 port returns the stored number for a known key, but the caller cannot tell a repeat from a new posting. For clearings a repeat finds no open candidate and would wrongly be held under `NO_UNIQUE_MATCH`. | (a) New element TraceEvents.sourceReference, looked up before posting or clearing. (user, 2026-12-04) |
| 2 | Data a held proposal needs for the posting after approval (R4) and for the approver check (open question 10 (i)). The F-02 proposal has no posting date, no source reference and no partner company code. | (a) Proposals.postingDate, Proposals.reference, ProposalLines.partnerCompanyCode. (user, 2026-12-04) |
| 3 | `TraceAction` values beyond the list of open question 12. | (a) Add START_RUN and COMPLETE_STEP; SCHEDULED_CHECK is left to INT-13. (user, 2026-12-04) |
| 4 | Setting `PNL_ACCOUNT_RANGES` (open question 7): its value, and what happens when it is missing or invalid. | (a) Refuse the request with a plain-language cause. (user, 2026-12-04) |
| 5 | Local mocked user IDs, which are stored as `decidedBy` and as the trace actor. | (a) controller and viewer. (user, 2026-12-04) |
| 6 | Who makes the approved lint kit change. No subagent may write in `tools/`. | (a) The main session, one line, its own commit (task 8). (user, 2026-12-04) |
| 7 | F-02 tests that pin the current enum values and setting keys (`test/db/schema.test.ts`, `test/demo-admin-service.test.ts`). | (a) Update them in task 6. (user, 2026-12-04) |

There is no new dependency and no deviation. The only lint kit change is the approved one in task 8.

## Verification

Commands that prove the work:

- `npx jest test/policy test/impact`
- `npx jest test/orchestrator test/workspace-service-decisions.test.ts`
- `npx jest test/db test/demo-admin-service.test.ts`
- `npm test`
- `npm run lint`
- `npm run lint:selftest`
- `npx cds compile srv --to csn`
- `git diff main --stat -- tools/lint`
- `git grep -n -E "@sap/cds|@sap-ai-sdk|langchain|Date\.now|new Date\(|Math\.random|process\.env|console\." -- srv/policy srv/impact`
- `git grep -n -E "25000|25,000" -- srv`
- `git grep -n "TraceEvents" -- srv`
- `git grep -n -i -E "ModelPort|@sap-ai-sdk" -- srv`
- `git log main..HEAD --format=%s`

## Tests written

### Tasks 1, 2 and 6 (pure policy and impact tests; F-02 test updates)

| File | Test | Criterion | Current result |
|---|---|---|---|
| `test/policy/permission-check.test.ts` | builds a snapshot with the user, the company codes and all seven actions (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | returns nothing for the empty or unreadable snapshot %p (F-04 AC-15, R9) (each case) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | allows the accruals agent to post in 1010 (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies the accruals agent posting in 1710 on the agent side, naming R9 (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies the closing advisor posting in 1010 on the agent side, because it lacks the action (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | allows the receivables agent to clear an open item in 1010 (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies the intercompany agent posting in 1710 on the user side when the snapshot allows only 1010 (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | allows the intercompany agent a posting touching 1010 and 1710 when both sides hold both codes (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies a posting touching 1010 and 1710 when the user holds only one of them (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies an action that the snapshot does not list, on the user side (F-04 AC-14, R9) | F-04 AC-14, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | denies every agent and every action on the user side for the snapshot %p (F-04 AC-15, R9) (each case) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/permission-check.test.ts` | gives the same answer when asked twice with the same inputs (F-04 AC-4, R9) | F-04 AC-4, R9 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | reads the seeded limit 25000.00 as 2,500,000 cents (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | reads 50000.00 as 5,000,000 cents (F-04 AC-7, R1) | F-04 AC-7, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | refuses the limit %p with a text naming the setting (F-04 AC-8, R1) (each case) | F-04 AC-8, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | lists the own and the partner company code, sorted and distinct (F-04 AC-9, R2) | F-04 AC-9, R2 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | lists only the own company code for lines without a partner company code (F-04 AC-9, R2) | F-04 AC-9, R2 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | posts 25,000.00 EUR automatically, at the limit (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | holds 25,000.01 EUR with OVER_LIMIT, just above the limit (F-04 AC-6, R1) | F-04 AC-6, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | gives the OVER_LIMIT hold a reason text naming R1, the amount 25,000.01 and the limit 25,000.00 (F-04 AC-6, R1, R5) | F-04 AC-6, R1, R5 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | takes the amount as the sum of the debits across several lines (F-04 AC-6, R1) | F-04 AC-6, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | holds the 48,200.00 EUR receipt 4500001008 against the seeded limit (F-04 AC-16, R1) | F-04 AC-16, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | posts 48,200.00 EUR automatically when the limit is 50000.00 (F-04 AC-7, R1) | F-04 AC-7, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | posts the seven seeded receipts at or below the limit and holds only 4500001008 (F-04 AC-16, R1) | F-04 AC-16, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | refuses an entry in USD with a text naming the currency (F-04 AC-8) | F-04 AC-8 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | holds a 3,150.00 EUR intercompany correction touching 1010 and 1710 with SECOND_COMPANY_CODE, below the limit (F-04 AC-9, R2) | F-04 AC-9, R2 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | gives the SECOND_COMPANY_CODE hold a reason text naming R2 (F-04 AC-9, R2, R5) | F-04 AC-9, R2, R5 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | posts 3,150.00 EUR automatically when the lines touch only 1010 (F-04 AC-9, R2) | F-04 AC-9, R2 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | holds 30,000.00 EUR touching 1010 and 1710 with SECOND_COMPANY_CODE (F-04 AC-10, R1, R2) | F-04 AC-10, R1, R2 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | names both R1 and R2 in the reason text when both hold (F-04 AC-10, R1, R2, R5) | F-04 AC-10, R1, R2, R5 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/posting-rules.test.ts` | gives identical results field by field when the 48,200.00 decision is evaluated twice (F-04 AC-4, R1) | F-04 AC-4, R1 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | clears 9000000931 automatically for TRF-77310, the one DC03 item of 6,480.00 EUR (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | clears 9000000931 and leaves 9000001032 (2,210.00) when both DC03 items are offered (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | holds with NO_UNIQUE_MATCH when two DC03 items of 6,480.00 EUR match (F-04 AC-12, R10) | F-04 AC-12, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | names R10, the bank reference and the two candidates in the reason text of a double match (F-04 AC-12, R10, R5) | F-04 AC-12, R10, R5 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | holds with NO_UNIQUE_MATCH when there is no candidate at all (F-04 AC-13, R10) | F-04 AC-13, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | holds a DC03 bank line of 6,480.01 EUR with NO_UNIQUE_MATCH, because no amount matches (F-04 AC-13, R10) | F-04 AC-13, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | holds with NO_UNIQUE_MATCH when the only item of the amount belongs to another business partner (F-04 AC-13, R10) | F-04 AC-13, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | names R10 in the reason text of a hold without a candidate (F-04 AC-13, R10, R5) | F-04 AC-13, R10, R5 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/clearing-rules.test.ts` | gives identical results when the same clearing is decided twice (F-04 AC-4, R10) | F-04 AC-4, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | accepts the demo controller for a proposal in 1010 (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | accepts the demo controller for a proposal touching 1010 and 1710 (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | refuses the technical user %s with 403 even with role Controller (F-04 AC-18, R3) (each case) | F-04 AC-18, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | names R3 in the refusal of a technical user (F-04 AC-18, R3) | F-04 AC-18, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | refuses a human without role Controller with 403 (F-04 AC-18, R3) | F-04 AC-18, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | refuses a controller holding only 1010 for a proposal touching 1010 and 1710 with 403 (F-04 AC-18, R3) | F-04 AC-18, R3 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | allows %s on %s (F-04 AC-25) (each case) | F-04 AC-25 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | treats approve on POSTED as a no-op that returns the proposal unchanged (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | refuses %s on %s with 409 (F-04 AC-25) (each case) | F-04 AC-25 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/policy/decision-rules.test.ts` | refuses approve of a pending NO_UNIQUE_MATCH proposal with 409 (F-04 AC-25, R10) | F-04 AC-25, R10 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | reads 40000000-89999999 as one inclusive range (F-04 AC-30, R13) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | reads the seeded setting PNL_ACCOUNT_RANGES (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | reads comma-separated ranges (F-04 AC-30, R13) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | refuses the ranges %p (F-04 AC-30, R13) (each case) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | gives -48200.00 for the 48,200.00 accrual on 51000000 against 21900000 (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | gives 0.00 for an entry with only balance-sheet lines 21900000 and 12100000 (F-04 AC-30, R13) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | counts a credit on a P&L account as a positive effect (F-04 AC-30, R13) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | includes both ends of a range and excludes the accounts just outside (F-04 AC-30, R13) | F-04 AC-30, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | gives identical results when the 48,200.00 effect is computed twice (F-04 AC-4, R13) | F-04 AC-4, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | does not flag 32,200.00 EUR against DS08 (15,300.00, 16,100.00, 16,900.00), exactly twice the mean (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | flags 32,200.01 EUR against DS08, one cent above twice the mean (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | flags 48,200.00 EUR against DS08 with reference average 16100.00 (F-04 AC-28, AC-16, R13) | F-04 AC-28, AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | flags none of the other seven seeded receipts against their own supplier history (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | gives DS01 the reference average 24733.33, rounding 24,733.333... down (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | rounds the reference average half up to cents (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | compares with the exact mean, not the rounded average (F-04 AC-28, R13) | F-04 AC-28, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | does not flag and gives no reference average with only two monthly amounts (F-04 AC-29, R13) | F-04 AC-29, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | does not flag and gives no reference average without any history (F-04 AC-29, R13) | F-04 AC-29, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | gives identical results when the 48,200.00 anomaly is computed twice (F-04 AC-4, R13) | F-04 AC-4, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/impact-calculator.test.ts` | is -1: approving removes the pending proposal from the blockers (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | counts nine automatic and two approved postings from zero: 11 postings and clearings, 9 without a human decision (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | counts seven automatic postings for the seven receipts at or below the limit (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | takes one away from postingsApproved on REVERSED (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | raises changeCounter by one on every event (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | leaves the posting counters unchanged on STATE_CHANGED (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | sets blockersNow to the recounted value passed in (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | does not change the figures it is given (F-04 AC-4, R13) | F-04 AC-4, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | gives identical results when the same event is applied twice to the same figures (F-04 AC-4, R13) | F-04 AC-4, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | sums pending proposals, open handoffs and open closing tasks (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/impact/key-figures.test.ts` | is zero when nothing is open (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/policy/` or `srv/impact/` missing) |
| `test/db/schema.test.ts` | types actionName of TraceEvents with an enum from db/types.cds with exactly the listed values (F-02 AC-6) (new ENUMS row: TraceAction) | F-04 AC-2, decision 7 | fails: TraceAction type missing |
| `test/db/schema.test.ts` | types code of Settings with an enum ... (F-02 AC-6) (ENUMS row gains PNL_ACCOUNT_RANGES) | F-04 AC-2, decision 7 | fails: 5 values, 6 expected |
| `test/db/schema.test.ts` | types every status, mode, role, intent, reasonCode, actorType, actionName, scenario and code element with an enum type (F-02 AC-6, F-04 AC-2) | F-04 AC-2 | fails: TraceEvents.actionName is String(40) |
| `test/demo-admin-service.test.ts` | seeds exactly the six setting codes, including the P&L account ranges (F-02 AC-10, F-04 AC-2) | F-04 AC-2 | fails: PNL_ACCOUNT_RANGES not seeded |
| `test/demo-admin-service.test.ts` | seeds the P&L account ranges 40000000-89999999 (F-04 AC-30, R13) | F-04 AC-30 | fails: setting undefined |

80 test definitions in the six pure files (it.each rows expand at run time), plus 5 changed or new in the F-02 files. Shared fixture: `test/fixtures/seed-files.ts` reads seed CSVs and `srv/_i18n/i18n.properties` from disk without CAP, so reason texts are checked for the rule ID (R5, R9, R3). Run: `npx jest test/policy test/impact test/db/schema.test.ts test/demo-admin-service.test.ts`.

### Tests written (tasks 3 to 5)

Shared helper `test/helpers/close-run.ts`: test run 1010 10/2026 started by `controller` with `snapshotForController(controller, [1010, 1710])`, `NOW` = 2026-10-31T10:00:00Z, posting date 2026-10-31, `setSetting`, posting requests built from `sim.Receipts` rows, the intercompany correction `IC-2026-1002`, the `TRF-77310` clearing, the controller `Decider`, and `expectReasonsNameRules()` (AC-34). Each `describe` block starts from the seed with `test.data.reset()` so that document numbers start at `0100000001`; proposals are recorded before each reset so the AC-34 test at the end of each DB file sees all of them. `it.each` rows count as one line below.

| File | Test | Criterion | Current result |
|---|---|---|---|
| `test/orchestrator/posting-requests.test.ts` | posts automatically as document 0100000001 (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes two journal lines with poster AGENT_ACCR_01 (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | creates no proposal (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes one POSTED event with reference 0100000001 (F-04 AC-5, R1) | F-04 AC-5, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | holds the entry for approval (F-04 AC-6, R1) | F-04 AC-6, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | creates one PENDING proposal with reason code OVER_LIMIT (F-04 AC-6, R1, R5) | F-04 AC-6, R1, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | names R1, the amount 25,000.01 and the limit 25,000.00 in the reason text (F-04 AC-6, R1, R5) | F-04 AC-6, R1, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes no journal line (F-04 AC-6, R1) | F-04 AC-6, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | posts receipt 4500001008 of 48,200.00 EUR automatically when AUTO_POST_LIMIT is 50000.00 (F-04 AC-7, R1) | F-04 AC-7, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | refuses 4,800.00 EUR with a cause naming AUTO_POST_LIMIT when the setting is %s (F-04 AC-8, R1) | F-04 AC-8, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | refuses a 4,800.00 entry in USD with a cause naming the currency (F-04 AC-8) | F-04 AC-8 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | holds it with reason code SECOND_COMPANY_CODE (F-04 AC-9, R2, R5) | F-04 AC-9, R2, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | names R2 in the reason text (F-04 AC-9, R2, R5) | F-04 AC-9, R2, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | posts nothing although 3,150.00 is below the limit (F-04 AC-9, R2) | F-04 AC-9, R2 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | creates exactly one proposal with reason code SECOND_COMPANY_CODE (F-04 AC-10, R1, R2) | F-04 AC-10, R1, R2 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | names both R1 and R2 in the reason text (F-04 AC-10, R1, R2, R5) | F-04 AC-10, R1, R2, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | denies the 4,800.00 EUR posting of the accruals agent (F-04 AC-15, R9) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | does not pass the posting to the ledger (F-04 AC-15, R9) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | creates no proposal (F-04 AC-15, R9) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes exactly one PERMISSION_DENIED event by AGENT_ACCR_01 as AGENT (F-04 AC-15, R9) | F-04 AC-15, R9 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | requests exactly the eight seeded receipts (F-04 AC-16) | F-04 AC-16 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | posts the seven receipts at or below 25,000.00 EUR as 0100000001 to 0100000007 (F-04 AC-16, R1) | F-04 AC-16, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes 14 journal lines, all with poster AGENT_ACCR_01 (F-04 AC-16, R1) | F-04 AC-16, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | holds the 48,200.00 EUR receipt as the only proposal, PENDING with OVER_LIMIT (F-04 AC-16, R1, R5) | F-04 AC-16, R1, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | flags the proposal as anomaly against a reference average of 16,100.00 (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | computes an effect on result of -48,200.00 and a blockers change of -1 (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | stores a non-empty idempotency key on the proposal (F-04 AC-16, R6) | F-04 AC-16, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | stores the lines 51000000 debit and 21900000 credit of 48,200.00 in 1010 (F-04 AC-16, R4) | F-04 AC-16, R4 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | stores purchase order 4500001008 and material document 5000002008 as sources (F-04 AC-16) | F-04 AC-16 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | counts postingsAuto = 7 on the run (F-04 AC-16, R13) | F-04 AC-16, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes 7 POSTED and 1 APPROVAL_REQUESTED events, all by AGENT_ACCR_01 as AGENT (F-04 AC-16, R1) | F-04 AC-16, R1 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | marks every outcome as a repeat (F-04 AC-17, R6) | F-04 AC-17, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | returns the stored document numbers and the stored proposal (F-04 AC-17, R6) | F-04 AC-17, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | writes no journal line, no proposal and no trace event, and postingsAuto stays 7 (F-04 AC-17, R6) | F-04 AC-17, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | fails the request of 4,800.00 EUR with a plain-language cause (F-04 AC-22, R7) | F-04 AC-22, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | records no journal line and no POSTED event (F-04 AC-22, R7) | F-04 AC-22, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | leaves postingsAuto unchanged (F-04 AC-22, R7) | F-04 AC-22, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | posts exactly one document when the request is repeated after the port recovers (F-04 AC-22, R6, R7) | F-04 AC-22, R6, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/posting-requests.test.ts` | carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5) | F-04 AC-34, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | clears automatically with clearing document 1400000001 (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | clears open item 9000000931 and leaves 9000001032 of 2,210.00 open (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | writes one CLEARED event by AGENT_AR_01 as AGENT with reference 1400000001 (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | creates no proposal (F-04 AC-11, R10) | F-04 AC-11, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | counts the clearing as an automatic posting (F-04 AC-11, R13) | F-04 AC-11, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | returns the stored clearing as a repeat with no new event, no proposal and no figure change (F-04 AC-11, R6, R10) | F-04 AC-11, R6, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | holds the clearing as one proposal with reason code NO_UNIQUE_MATCH (F-04 AC-12, R10, R5) | F-04 AC-12, R10, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | names R10 in the reason text (F-04 AC-12, R10, R5) | F-04 AC-12, R10, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | leaves both 6,480.00 items of DC03 open (F-04 AC-12, R10) | F-04 AC-12, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | issues no clearing document (F-04 AC-12, R10) | F-04 AC-12, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | writes no CLEARED event (F-04 AC-12, R10) | F-04 AC-12, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | holds the clearing with reason code NO_UNIQUE_MATCH (F-04 AC-13, R10, R5) | F-04 AC-13, R10, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | clears nothing (F-04 AC-13, R10) | F-04 AC-13, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/clearing-requests.test.ts` | carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5) | F-04 AC-34, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | refuses %s as decider with 403 and keeps the proposal PENDING (F-04 AC-18, R3) | F-04 AC-18, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | returns the proposal with status POSTED and document number 0100000008 (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | stores status POSTED, document 0100000008, decided by controller at 2026-10-31T10:00:00Z (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | posts the journal lines of 0100000008 under AGENT_ACCR_01, not the controller (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes APPROVED by controller as HUMAN, then POSTED by AGENT_ACCR_01 as AGENT with reference 0100000008 (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | counts postingsApproved = 1 and raises changeCounter (F-04 AC-20, R13) | F-04 AC-20, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | returns the proposal unchanged when approve is called again (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | sets the proposal back to PENDING with no document number (F-04 AC-26) | F-04 AC-26 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | issues a new idempotency key (F-04 AC-26, R6) | F-04 AC-26, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes one REVERSED event by controller as HUMAN with reference 0100000008 (F-04 AC-26) | F-04 AC-26 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | sets postingsApproved back to 0 (F-04 AC-26, R13) | F-04 AC-26, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | posts a new document 0100000009 on the next approve (F-04 AC-26, R6) | F-04 AC-26, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | yields exactly one journal document (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | stores that document number on the POSTED proposal (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes one APPROVED and one POSTED event (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | raises postingsApproved by exactly one (F-04 AC-21, R6) | F-04 AC-21, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | fails the approval with a plain-language cause (F-04 AC-23, R7) | F-04 AC-23, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | leaves the proposal APPROVED without a document number (F-04 AC-23, R7; open question 4) | F-04 AC-23, R7; open question 4 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes one APPROVED event and no POSTED event (F-04 AC-23, R7) | F-04 AC-23, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes no journal line (F-04 AC-23, R7) | F-04 AC-23, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | posts exactly one document on the second approve, with no second APPROVED event (F-04 AC-23, R6, R7) | F-04 AC-23, R6, R7 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | sets status REJECTED with decider controller and time 2026-10-31T10:00:00Z (F-04 AC-24, R3) | F-04 AC-24, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes no journal line on reject (F-04 AC-24) | F-04 AC-24 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes a REJECTED event by controller as HUMAN (F-04 AC-24) | F-04 AC-24 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | sets status PENDING (F-04 AC-27) | F-04 AC-27 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | writes a REOPENED event by controller as HUMAN (F-04 AC-27) | F-04 AC-27 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | posts exactly one document on a later approve (F-04 AC-27, R6) | F-04 AC-27, R6 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | refuses %s on the %s proposal with 409 and changes nothing (F-04 AC-25) | F-04 AC-25 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | refuses approve on a NO_UNIQUE_MATCH clearing proposal with 409 and changes nothing (F-04 AC-25, R10; open question 13) | F-04 AC-25, R10; open question 13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | answers %s on an unknown proposal ID with 404 and changes nothing (F-04 AC-25) | F-04 AC-25 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/proposal-lifecycle.test.ts` | carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5) | F-04 AC-34, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | holds exactly two proposals: the 48,200.00 accrual and the 3,150.00 intercompany correction (F-04 AC-31, R1, R2) | F-04 AC-31, R1, R2 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | counts postingsAuto = 9 (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | counts postingsApproved = 2 (F-04 AC-31, R13) | F-04 AC-31, R13 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | creates exactly 10 journal documents (F-04 AC-31, R4) | F-04 AC-31, R4 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | creates exactly 1 clearing document, 1400000001 (F-04 AC-31, R10) | F-04 AC-31, R10 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | keeps amount, account, company code, currency and date of every request unchanged in the journal (F-04 AC-31, R4) | F-04 AC-31, R4 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | gives every journal document exactly the numbers the ledger returned, 0100000001 to 0100000010 (F-04 AC-31, R4) | F-04 AC-31, R4 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | records time, actor, actor type and action name on every trace event of the run (F-04 AC-32) | F-04 AC-32 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | writes 10 POSTED, 1 CLEARED, 2 APPROVAL_REQUESTED and 2 APPROVED events (F-04 AC-32) | F-04 AC-32 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | gives every POSTED and CLEARED event the document number as reference (F-04 AC-32) | F-04 AC-32 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | records every agent action under a technical user with actor type AGENT, never a human (F-04 AC-32, R3) | F-04 AC-32, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | records every human decision with actor type HUMAN and the controller as actor (F-04 AC-32, R3) | F-04 AC-32, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/close-run-check.test.ts` | gives every proposal a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5) | F-04 AC-34, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts`, `proposal-lifecycle.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | inserts exactly one row for one event (F-04 AC-33) | F-04 AC-33 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | stores time, actor, actor type, action name, reference and source reference as given (F-04 AC-32) | F-04 AC-32 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | stores a rendered text, not the text key (F-04 AC-32) | F-04 AC-32 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | leaves an earlier event unchanged when a second event is written (F-04 AC-33) | F-04 AC-33 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | finds the stored document number of a POSTED event by run, actor and source reference (F-04 AC-17, R6) | F-04 AC-17, R6 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/orchestrator/trace-writer.test.ts` | finds nothing for %s (F-04 AC-17, R6) | F-04 AC-17, R6 | fails: module not found (TS2307, `srv/orchestrator/trace-writer.ts` missing) |
| `test/workspace-service-decisions.test.ts` | answers approve without credentials with 401 and keeps the proposal PENDING (F-04 AC-19, R3) | F-04 AC-19, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | answers %s by a user with role Viewer only with 403 and keeps the proposal PENDING (F-04 AC-19, R3) | F-04 AC-19, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | writes no trace event for a refused call (F-04 AC-19, R3) | F-04 AC-19, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | answers approve by the demo controller with 200 and status POSTED (F-04 AC-19, AC-20, R3) | F-04 AC-19, AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | records the controller as decider and AGENT_ACCR_01 as poster after the HTTP approval (F-04 AC-20, R3) | F-04 AC-20, R3 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | answers approve on an unknown proposal ID with 404 (F-04 AC-25) | F-04 AC-25 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | carries a reason code and a reason text naming R1, R2 or R10 on every proposal (F-04 AC-34, R5) | F-04 AC-34, R5 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |
| `test/workspace-service-decisions.test.ts` | answers %s on TraceEvents of the %s service with 4xx and leaves the event unchanged (F-04 AC-33) | F-04 AC-33 | fails: module not found (TS2307, `srv/orchestrator/posting-requests.ts` missing) |

111 test definitions in six files. Run: `npx jest test/orchestrator test/workspace-service-decisions.test.ts`. All six suites fail to compile with TS2307: the modules under `srv/orchestrator/` and `srv/policy/` do not exist yet. A type check against stubs of the contract signatures in a scratch copy showed no other error in these files; ESLint and Prettier pass on them. The users `controller` and `viewer` (package.json), the four actions, the `PNL_ACCOUNT_RANGES` seed row and `TraceEvents.sourceReference` are also needed before these tests can pass (task 7).
