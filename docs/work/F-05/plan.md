---
id: F-05
branch: feature/20261205_03_orchestrator-and-replay
parallel-safe: no
---

# Plan for F-05

## Approach

F-05 adds the agent runtime of architecture 5.2 (orchestrator), 5.3 (agent runtime) and 5.4 (model access) on top of the F-04 core. The CAP layer stays in `srv/orchestrator/`: the run start with the plan template, a step runner that starts steps 1 and 2 together, the bounded agent loop, the model-call wrapper (15-second cancel, prompt hash log, usage count, number check), the activity writer and the run-state refresh. Decisions and calculations go to `srv/policy/` as pure functions: run and step state (decision 5), the accrual entry and its posting date (R4, decision 7), and the number check (R4, R13). The two agents sit in `srv/agents/<agent>/` as an `.agent.ts` definition plus one `.tool.ts` per tool. They reach ledger, closing tasks, posting and model only through interfaces in `srv/ports/`, injected by the orchestrator, so the F-10 adapter can be added in `srv/adapters/model/` without touching them. The pattern is F-04: `cds.test(ROOT)` once per file on in-memory SQLite with the seed, every DB write in `inTransaction`, texts as `TextRef` rendered through `renderText`, port failures provoked with `jest.spyOn(SimLedgerAdapter.prototype, ...)`.

Findings that shape the plan (checked in the repository, not assumed):

- **Agents may not import the orchestrator.** Development standards, SRV-10 table: `srv/agents/` may import ports, policy, impact and the agent framework. `requestPosting` lives in `srv/orchestrator/posting-requests.ts`. The plan therefore puts the request and outcome types of `requestPosting` into a new `srv/ports/posting.port.ts`, and `posting-requests.ts` imports and re-exports them, so that the F-04 tests and imports keep working. The agent contract (tool and agent definitions, tool context) goes into `srv/ports/agent.port.ts` (types only).
- **One permission check per tool call.** `requestPosting` already runs the F-04 check and writes `PERMISSION_DENIED` (F-04 AC-15). The loop therefore checks every other tool itself, and leaves the check of `requestPosting` to F-04, so that a batch of 8 posting requests gives exactly 8 checks with action `POST_JOURNAL_ENTRY` (AC-15). The F-04 helper `denial` in `posting-requests.ts` moves unchanged into `srv/orchestrator/permission-gate.ts` and is used by both.
- **Where the binder lives.** `srv/adapters/index.ts` falls under "other adapters", which may never import the AI SDK. The F-10 adapter will. The model binder therefore goes into `srv/adapters/model/index.ts` (`index.ts` is exempt from FILE-03).
- **Stored responses as JSON.** FILE-03 requires `.adapter.ts` for every TypeScript file in `srv/adapters/`. The stored responses are data, so they go into `srv/adapters/model/storyline-responses.json`, read once with `node:fs` relative to `__dirname`. `tsconfig.json` has no `resolveJsonModule`, and none is added. F-08 must check that `cds build` copies the file. The developer confirms this with `npx cds build --for nodejs` into a scratch folder, or records it as an open point.
- **The lint kit needs no change for F-05 to pass.** `enumElements` in `tools/lint/standards.config.mjs` (line 111) does not contain `outcome`. The new element is typed by an enum anyway, so CDS-10 is met, but the kit will not enforce it. Adding `outcome` is a separate task (task 11), approved by the user on 2026-12-05.
- **Seed-pinning tests.** `test/db/schema.test.ts` pins the `TraceAction` values exactly (`ENUMS`) and the list `CODE_ELEMENTS`. Both must be updated for `TOOL_CALL` and the new `outcome` element (task 9).
- **Document numbering.** `SimLedgerAdapter` takes the next number after the highest in `sim.JournalEntries`. AC-12 (second run gets `0100000009` to `0100000015`) follows from this. AC-13 ("two runs on a freshly loaded seed") can reset the numbering by deleting the run's journal rows, or by a second `cds.deploy` of the seed.
- **Run status after decisions.** No F-04 test asserts `Runs.status`. A run-state refresh inside the F-04 lifecycle's `change()` therefore breaks no existing test (task 18).

## Contract change

### `db/types.cds` (decision 10)

```cds
type TraceAction : String(30) enum {
  START_RUN;
  COMPLETE_STEP;
  POSTED;
  CLEARED;
  APPROVAL_REQUESTED;
  APPROVED;
  REJECTED;
  REVERSED;
  REOPENED;
  PERMISSION_DENIED;
  TOOL_CALL;              // new: every executed or attempted tool call of an agent (INT-08)
}

type TraceOutcome : String(20) enum {   // new
  SUCCEEDED;
  FAILED;
}
```

### `db/schema.cds`

```cds
using { ..., closeworkspace.TraceOutcome } from './types';

entity TraceEvents : cuid, managed {
  // ... F-02 and F-04 elements unchanged ...
  outcome : TraceOutcome;   // new: set on TOOL_CALL events only, null on every other event
}
```

No other entity changes. `PlanStepStatus` already contains `FAILED`. `AgentActionStatus` already has `DONE` and `FAILED`. `ModelUsageStats` (`run`, `consumer`, `calls`, `inputTokens`, `outputTokens`) is used as it is.

### `db/labels.cds` and `db/_i18n/i18n.properties` (CDS-16)

```cds
annotate closeworkspace.TraceEvents with {
  outcome @title: '{i18n>traceEvent.outcome}';
};
```

One new key: `#XFLD: Outcome of a tool call in the trace` / `traceEvent.outcome=Outcome`.

### Services

There is no change to `srv/workspace-service.cds`, `srv/governance-service.cds` or `srv/demo-admin-service.cds`. `TraceEvents` stays `@readonly` in both services (AC-38). The start of a run is an internal TypeScript operation. INT-01 wires it to `sendMessage`.

### `package.json`

One new entry under `dependencies`: `"zod": "^4"` (decision 3; zod 4 for `z.toJSONSchema`). No other dependency, no `@sap-ai-sdk/*` and no `langchain` (AC-3).

### Ports (`srv/ports/`, types and interfaces only)

```ts
// srv/ports/model.port.ts  (architecture 5.4; decision 3) — the only boundary to a model
export type ModelConsumer = 'CLOSING_ADVISOR' | 'ACCRUALS' | 'INTERCOMPANY' | 'CASH_MATCHING' | 'RECEIVABLES' | 'CONVERSATION'; // values of ModelUsageConsumer
export interface ModelCallKey { consumer: ModelConsumer; stepSeqNo: number; callNo: number }   // replay key (decision 4); a live adapter ignores it
export interface ToolDescription { name: string; description: string; inputSchema: Record<string, unknown> }  // JSON schema from z.toJSONSchema
export type TranscriptEntry =
  | { role: 'TOOL_CALLS'; calls: { tool: string; input: unknown }[] }
  | { role: 'TOOL_RESULT'; tool: string; output: unknown };                // model view of the output only (R8)
export interface ToolSelectionRequest { key: ModelCallKey; task: string; tools: ToolDescription[]; transcript: TranscriptEntry[]; signal: AbortSignal }
export type ToolSelection =
  | { kind: 'TOOL_CALLS'; calls: { tool: string; input: unknown }[] }     // one iteration may return several calls (decision 2)
  | { kind: 'FINAL' };                                                      // no figures: the result comes from tool results (R13)
export interface PhrasingRequest { key: ModelCallKey; instruction: string; placeholders: string[]; signal: AbortSignal } // names only, never values (R4)
export interface ModelResponse<T> { value: T; inputTokens: number; outputTokens: number }
export interface ModelPort {
  selectTools(request: ToolSelectionRequest): Promise<ModelResponse<ToolSelection>>;
  phrase(request: PhrasingRequest): Promise<ModelResponse<string>>;       // text with {name} placeholders
}

// srv/ports/posting.port.ts  (types moved from srv/orchestrator/posting-requests.ts, unchanged in shape)
export interface PostingRequestLine { glAccount: string; debit: string; credit: string; partnerCompanyCode?: string }
export interface PostingRequest { runId: string; agentCode: string; companyCode: string; postingDate: string; reference: string;
  currency: string; supplier?: string; title: string; summary: string; sources: { description: string; reference: string }[]; lines: PostingRequestLine[] }
export type RequestOutcome =
  | { kind: 'POSTED' | 'CLEARED'; documentNumber: string; isRepeat: boolean }
  | { kind: 'HELD'; proposalId: string; isRepeat: boolean }
  | { kind: 'DENIED'; text: string };
export interface PostingPort { requestPosting(request: PostingRequest, now: string): Promise<RequestOutcome> }

// srv/ports/agent.port.ts  (AD-04; the contract between the agent loop and the agents)
import type { ZodType } from 'zod';
export interface TextRef { key: string; args: string[] }                  // same shape as policy TextRef
export interface ToolContext {
  run: { id: string; companyCode: string; fiscalPeriod: string };       // run.id goes into posting requests, never into a prompt (R8)
  ledger: LedgerPort; closingTasks: ClosingTaskPort; posting: PostingPort;
  memory: Map<string, unknown>;                                         // step-scoped results of earlier tool calls (AC-22)
  render(text: TextRef): string;
  now(): string;
}
export type ToolPermission = { action: string; companyCodes(input: unknown, context: ToolContext): string[] } | 'IN_REQUEST';
export interface ToolResult<O> {
  output: O;                       // validated against the tool's output schema
  modelView: unknown;              // what the model sees (no IDs, keys, time stamps, amounts; R8)
  sourceReference?: string;        // purchase order, for the TOOL_CALL event
  activity?: TextRef;              // one activity entry (posting, proposal; decision 8)
  posting?: 'POSTED' | 'HELD';     // counted for the step result (R13); DENIED fails the step
}
export interface ToolDefinition<I = unknown, O = unknown> {
  name: string; description: string; input: ZodType<I>; output: ZodType<O>;
  permission: ToolPermission;
  execute(input: I, context: ToolContext): Promise<ToolResult<O>>;     // throws ToolError (TextRef) on unknown reference or port failure
}
export interface AgentDefinition {
  code: 'CLOSING_ADVISOR' | 'ACCRUALS';
  task: string;                                                         // fixed prompt text; no run data (R8)
  tools: ToolDefinition[];
  stepResult(results: ToolResult<unknown>[]): TextRef;                 // counts from tool results only (R13)
}
```

Correction decided by the orchestrator during task 10 (development standards, SRV-10: `srv/ports/` holds types only, no classes): `ModelCallError` is not a shared class. `srv/ports/model.port.ts` defines the failure shape `ModelCallFailure { text: { key: string; args: string[] } }` and the type `ToolCall { tool; input }` used by `ToolSelection` and `TranscriptEntry`. Adapters and the orchestrator reject with an object of that shape and recognise it by shape (a type guard may live in the orchestrator); `srv/orchestrator/model-calls.ts` may keep a local error class that carries the same `text`. Task 10 also adds `trace.toolCallForSource` next to `trace.toolCall`, so the text with and without a source reference needs no concatenation (I18N-08); `model.iterationLimit`, `model.stepBudget` and `model.timeout` take the limit as `{0}` from `AGENT_LIMITS`.

`ToolError` is a plain error type with a `TextRef`. It may not be a class in `srv/ports/`, so it lives in `srv/agents/tool-error.tool.ts` as a class.

### Pure layer (`srv/policy/`)

```ts
// srv/policy/run-state.ts  (architecture 7.5; decision 5)
export type StepStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'NEEDS_DECISION' | 'HANDED_OVER' | 'DONE' | 'REJECTED_RETURNED' | 'READY' | 'FAILED';
export type RunStatus = 'PLANNING' | 'RUNNING' | 'WAITING_FOR_DECISION' | 'COMPLETED' | 'FAILED';
export function stepOutcome(input: { failed: boolean; heldProposals: number }): 'DONE' | 'NEEDS_DECISION' | 'FAILED';
export function deriveRunStatus(input: { current: RunStatus; steps: StepStatus[]; pendingProposals: number }): RunStatus;
//   COMPLETED stays COMPLETED (INT-09). Pending > 0: WAITING_FOR_DECISION. Else any IN_PROGRESS: RUNNING.
//   Else any FAILED: FAILED. Else RUNNING (waiting for step 5). A run with a failed step is never COMPLETED.

// srv/policy/accrual-entry.ts  (R4; decisions 1 and 7)
export function lastDayOfPeriod(fiscalPeriod: string): string;   // 'MM/YYYY' -> 'YYYY-MM-DD', leap years; throws on another format
export interface AccrualEntry { companyCode: string; postingDate: string; reference: string; currency: string; supplier: string;
  description: string; purchaseOrder: string; materialDocument: string; lines: PostingLine[] }
export function buildAccrualEntry(receipt: Receipt, fiscalPeriod: string): AccrualEntry;
//   debit receipt.glAccount (51000000), credit receipt.offsetAccount (21900000), amount unchanged, reference = purchase order

// srv/policy/number-check.ts  (architecture 5.4; R4, R13)
export function numberTokens(text: string): string[];            // /\d+(?:[.,]\d+)*/g
export function checkPhrasing(input: { output: string; instruction: string; values: Record<string, string> }):
  { ok: true; text: string } | { ok: false; offending: string[] };
//   every number token of the raw output must be a token of the instruction or of a value; then {name} is replaced by values[name]
```

### CAP layer (`srv/orchestrator/`)

```ts
// srv/orchestrator/run-start.ts  (architecture 5.2, 7.1, 9; decisions 1 and 9)
export interface StartInput { companyCode: string; fiscalPeriod: string; goalText: string; user: { id: string; companyCodes: string[] } }
export interface StartOptions { modelAdapters?: ModelAdapters; ports?: Partial<Ports>; now?: () => string }  // test seams: AC-9, AC-10, AC-27, fixed clock
//   `ports` replaces only the agents' tool ports; blocker counts and F-04 requests keep bindPorts(run.mode)
export function startRun(input: StartInput, options?: StartOptions): Promise<{ runId: string; settled: Promise<void> }>;
//   SCRIPTED must be exactly 'true', else RequestError 400 'setting.scriptedRequired' and nothing written (AC-33).
//   One transaction: Runs (PLANNING, mode from MODE, CLOSE_STATUS, startedBy, snapshotForController(user.id, user.companyCodes),
//   blockersAtStart = blockersNow = countBlockers(0, 0, open tasks)), five PlanSteps (plan template), START_RUN (user, HUMAN),
//   then status RUNNING (STATE_CHANGED). Returns after commit; `settled` runs steps 1 and 2 (setImmediate) and never rejects.

// srv/orchestrator/plan-template.ts  (INT-02)
export const PLAN_TEMPLATE: { seqNo: number; titleKey: string; agentCode: AgentCode | null; startsAtRunStart: boolean }[];
//   1 plan.readClosingTaskList CLOSING_ADVISOR true; 2 plan.postAccruals ACCRUALS true; 3 plan.reconcileIntercompany INTERCOMPANY false;
//   4 plan.matchUnappliedCash CASH_MATCHING false; 5 plan.summariseCloseStatus null false

// srv/orchestrator/step-runner.ts
export function runAgentStep(input: { runId: string; seqNo: number; model: ModelPort; ports?: Partial<Ports>; now: () => string }): Promise<void>;
//   step IN_PROGRESS; runAgentLoop; then step DONE / NEEDS_DECISION / FAILED (stepOutcome), step-result or failure activity,
//   COMPLETE_STEP by the agent if not failed; refreshRunStatus. Exported for AC-10, AC-15 to AC-22, AC-17 (re-run).

// srv/orchestrator/agent-loop.ts  (AD-04, architecture 5.3; decision 2)
export const AGENT_LIMITS = { iterations: 8, stepBudgetMs: 30_000, modelCallMs: 15_000 };
export type LoopResult = { ok: true; results: ToolResult<unknown>[]; heldProposals: number } | { ok: false; text: TextRef };
export function runAgentLoop(input: { agent: AgentDefinition; context: ToolContext; grant: AgentGrant; snapshot: string;
  stepSeqNo: number; model: ModelPort }): Promise<LoopResult>;
//   per iteration: model call (selectTools) with timeout min(15 s, rest of budget); FINAL ends; for each call of the batch in order:
//   parse input (zod, strict) -> permission (gate, unless IN_REQUEST) -> execute -> parse output -> TOOL_CALL SUCCEEDED + activity.
//   Validation failure, ToolError, RequestError, or DENIED from requestPosting: TOOL_CALL FAILED (not for a denial) and stop;
//   the remaining calls of the batch are not executed (R7). Iteration 8 without FINAL, budget exhausted: ok false, no trace event.

// srv/orchestrator/model-calls.ts  (architecture 5.4, 7.6; decisions 4 and 6)
export class ModelCallError extends Error { readonly text: TextRef }
export function callSelectTools(port: ModelPort, request: Omit<ToolSelectionRequest, 'signal'>, runId: string, timeoutMs: number): Promise<ToolSelection>;
export function callPhrasing(port: ModelPort, request: Omit<PhrasingRequest, 'signal' | 'placeholders'>, values: Record<string, string>, runId: string): Promise<string>;
//   sha256 of the canonical JSON of the request without key and signal; cds.log('model').info with consumer, step, call, hash (AC-13);
//   AbortController + timer, rejects with ModelCallError 'model.timeout' (AC-19); usage + 1 call, + returned tokens (AC-32);
//   phrasing: checkPhrasing, rejects with ModelCallError 'model.numberCheckFailed' (AC-25). No trace event in any of these.

// srv/orchestrator/model-usage.ts
export function countModelCall(runId: string, consumer: ModelConsumer, tokens: { input: number; output: number }): Promise<void>;

// srv/orchestrator/activity-writer.ts  (INT-03 data; decision 8)
export function writeActivity(input: { runId: string; stepId: string; agentCode: string; text: TextRef; status: 'DONE' | 'FAILED'; occurredAt: string }): Promise<void>;
//   insert AgentActions; applyKeyFigureEvent(run, 'STATE_CHANGED') (AC-35)

// srv/orchestrator/run-state.ts
export function refreshRunStatus(runId: string): Promise<void>;   // deriveRunStatus; on change UPDATE + STATE_CHANGED; caller's transaction
export function setStepStatus(stepId: string, status: StepStatus): Promise<void>;  // UPDATE + STATE_CHANGED

// srv/orchestrator/permission-gate.ts  (moved from posting-requests.ts, behaviour unchanged)
export function deniedToolCall(input: { run: Row; agent: AgentGrant; action: AgentAction; companyCodes: string[]; sourceReference?: string; now: string }): Promise<{ text: string } | undefined>;

// srv/orchestrator/trace-writer.ts  (changed)
//   TraceAction gains 'TOOL_CALL'; TraceInput gains outcome?: 'SUCCEEDED' | 'FAILED'; insert writes outcome ?? null.

// srv/orchestrator/proposal-lifecycle.ts  (changed)
//   change(): after applyKeyFigureEvent, await refreshRunStatus(runId) in the same transaction (AC-7, AC-28; decision 5).
```

### Model adapters (`srv/adapters/model/`)

```ts
// srv/adapters/model/replay.adapter.ts  (AD-07; decisions 3 and 4)
export interface StoredResponse { consumer: ModelConsumer; stepSeqNo: number; callNo: number; placeholder: string;
  selection?: ToolSelection; phrasing?: string }
export class ReplayModelAdapter implements ModelPort {
  constructor(responses?: StoredResponse[]);   // default: storyline-responses.json, validated with zod on load
  // lookup by (consumer, stepSeqNo, callNo) only; prompt content is ignored (AC-12). Miss: throws ModelCallError 'model.replayMiss'
  // with consumer, step, call (AC-14). Tokens 0 (decision 6).
}

// srv/adapters/model/index.ts
export interface ModelAdapters { replay: ModelPort; live?: ModelPort }   // live arrives with F-10
export function defaultModelAdapters(): ModelAdapters;                   // { replay: new ReplayModelAdapter() }
export function bindModelPort(scripted: boolean, adapters: ModelAdapters): ModelPort;  // scripted: replay; else live or throw
```

`srv/adapters/model/storyline-responses.json` holds 6 responses. Each has `"placeholder": "Hand-written for F-05; replace with a response recorded from a rehearsal run in F-10."`:

| Consumer | Step | Call | Response |
|---|---|---|---|
| `CLOSING_ADVISOR` | 1 | 1 | `TOOL_CALLS`: `listClosingTasks {}` |
| `CLOSING_ADVISOR` | 1 | 2 | `FINAL` |
| `ACCRUALS` | 2 | 1 | `TOOL_CALLS`: `listUninvoicedReceipts {}` |
| `ACCRUALS` | 2 | 2 | `TOOL_CALLS`: 8 × `buildAccrualEntry { "materialDocument": "5000002001" … "5000002008" }` |
| `ACCRUALS` | 2 | 3 | `TOOL_CALLS`: 8 × `requestPosting { "materialDocument": "5000002001" … "5000002008" }` |
| `ACCRUALS` | 2 | 4 | `FINAL` |

No response contains an amount, account, date or company code (AC-23, AC-24). The material document numbers are references taken from the tool result of call 1 (R4: chosen by reference, AC-22).

### Agents (`srv/agents/`)

| File | Tool / agent | Input schema (zod, `.strict()`) | Permission | Model view of the output |
|---|---|---|---|---|
| `closing-advisor/closing-advisor.agent.ts` | agent `CLOSING_ADVISOR`, step result `activity.closingTasksRead` (open, total) | | | |
| `closing-advisor/list-closing-tasks.tool.ts` | `listClosingTasks` | `{}` | `READ_CLOSING_TASKS`, run company code | `{ seqNo, title, owner, isOpen }[]` |
| `accruals/accruals.agent.ts` | agent `ACCRUALS`, step result `activity.accrualsDone` (posted, held) | | | |
| `accruals/list-uninvoiced-receipts.tool.ts` | `listUninvoicedReceipts` | `{}` (company code and period from the run) | `READ_RECEIPTS`, run company code | `{ purchaseOrder, materialDocument, supplierName, description }[]`, stored in `memory` |
| `accruals/build-accrual-entry.tool.ts` | `buildAccrualEntry` | `{ materialDocument: string }` | `READ_RECEIPTS`, receipt's company code | `{ materialDocument, built: true }`; entry from `buildAccrualEntry` stored in `memory`; unknown reference: `ToolError 'tool.unknownReference'` |
| `accruals/request-posting.tool.ts` | `requestPosting` | `{ materialDocument: string }` (an amount, account or date is an unknown key and fails, AC-21) | `IN_REQUEST` (F-04 check) | `{ purchaseOrder, result: 'POSTED' \| 'HELD', documentNumber? }`; never the proposal ID (R8) |
| `tool-error.tool.ts` | `ToolError` with `TextRef` | | | |

The posting request is built in code from the stored `AccrualEntry`. It uses the title `accrual.title`, the summary `accrual.summary`, and the sources `source.purchaseOrder` and `source.materialDocument`, all rendered through `context.render`.

### Service texts (`srv/_i18n/i18n.properties`; I18N-01, I18N-02, I18N-08)

- `#XTIT` plan steps: `plan.readClosingTaskList`, `plan.postAccruals`, `plan.reconcileIntercompany`, `plan.matchUnappliedCash`, `plan.summariseCloseStatus`. These five render to the exact titles of AC-5.
- `#XTIT` run title: `run.title`, with period and company code.
- `#XMSG` trace: `trace.toolCall` (tool name, and the source reference if there is one).
- `#XMSG` activity: `activity.posted` (document, purchase order, amount), `activity.held` (purchase order, amount, rule), `activity.closingTasksRead` (open, total), `activity.accrualsDone` (posted, held).
- `#YMSG` failures, each with what happened and what it means. Each names no figure that is not in a tool result:
  - `activity.toolFailed` (tool description, cause)
  - `activity.toolInputRejected` (tool)
  - `tool.unknownReference` (reference)
  - `model.replayMiss` (agent, step, call)
  - `model.timeout` (seconds)
  - `model.iterationLimit` (8)
  - `model.stepBudget` (30)
  - `model.numberCheckFailed`
- `#XMSG` tool descriptions for the failure texts: `tool.listClosingTasks`, `tool.listUninvoicedReceipts` ("the receipts without invoice", AC-26), `tool.buildAccrualEntry`, `tool.requestPosting`.
- `#YMSG` start: `setting.scriptedRequired`. It names `SCRIPTED` and says to set it to `true` (AC-33).
- `#XFLD` sources: `source.purchaseOrder`, `source.materialDocument`. `#XTIT` posting texts: `accrual.title`, `accrual.summary`.

A permission denial uses the F-04 texts (`permission.deniedUser`, `permission.deniedAgent`). They already name R9 and the side.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | test-author | Pure tests: run and step state, accrual entry and posting date, number check. They fail now because the modules do not exist. | `test/policy/run-state.test.ts`, `test/policy/accrual-entry.test.ts`, `test/policy/number-check.test.ts` | AC-2, AC-6, AC-7, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28 |
| 2 | test-author | Test helpers. A scripted `ModelPort` double: a sequence of `ToolSelection` or text, an optional delay per call, a record of every request, and a throwing variant. `startTestRun(options)`: start with the seed setup, `controller` (1010, 1710), fixed clock `2026-10-31T10:00:00Z`, and await `settled`. Readers for steps, activity entries, usage rows and trace by actor. | `test/helpers/scripted-model.ts`, `test/helpers/close-run.ts` | AC-2 |
| 3 | test-author | Replay adapter tests: lookup by key, miss, placeholder marker, and no amounts, accounts or dates in the stored file. | `test/adapters/model/replay-adapter.test.ts` | AC-11, AC-12, AC-14, AC-23, AC-24 |
| 4 | test-author | Model-call tests: hash log, timeout with fake timers, phrasing number check through the port, usage counting. | `test/orchestrator/model-calls.test.ts` | AC-13, AC-19, AC-25, AC-32 |
| 5 | test-author | Run start tests: returned state, plan template, refusal on `SCRIPTED`, `changeCounter`. | `test/orchestrator/run-start.test.ts` | AC-4, AC-5, AC-33, AC-35 |
| 6 | test-author | Agent loop tests, driving `runAgentStep` for the accruals step with the scripted model: batch, partial batch failure, re-run, limits, validation, unknown reference, denial, and the replay-versus-scripted comparison. | `test/orchestrator/agent-loop.test.ts` | AC-10, AC-15, AC-16, AC-17, AC-18, AC-20, AC-21, AC-22, AC-29 |
| 7 | test-author | Storyline replay end to end: outcome, approval, timing, second adapter, second run, hashes, replay miss, journal content, prompts, usage, activity, trace, outcome element on events. | `test/orchestrator/storyline-run.test.ts` | AC-6, AC-7, AC-8, AC-9, AC-10, AC-12, AC-13, AC-14, AC-24, AC-31, AC-32, AC-34, AC-36, AC-37 |
| 8 | test-author | Step failure and run state tests: receipts read fails, step 1 fails while step 2 waits, approval after a failure, empty snapshot. | `test/orchestrator/step-failures.test.ts` | AC-26, AC-27, AC-28, AC-30 |
| 9 | test-author | Model and trace integrity. Update `test/db/schema.test.ts`: `TraceAction` gains `TOOL_CALL`, a new `ENUMS` row for `TraceEvents.outcome` with `SUCCEEDED` and `FAILED`, and `outcome` in `CODE_ELEMENTS`. HTTP `PATCH` and `DELETE` on a `TOOL_CALL` event in both services. | `test/db/schema.test.ts`, `test/workspace-service-trace.test.ts` | AC-37, AC-38 |
| 10 | backend-developer | Contract: `npm install zod@^4` (dependencies), `db/types.cds`, `db/schema.cds`, `db/labels.cds`, `db/_i18n/i18n.properties`, `srv/_i18n/i18n.properties` with all keys of "Service texts", `trace-writer.ts` (`TOOL_CALL`, `outcome`), and the three port files. Move `PostingRequest` and `RequestOutcome` into `srv/ports/posting.port.ts` and re-export them from `posting-requests.ts`. Check with `npx cds compile srv --to csn`, `npm run lint:cds`, `npm run lint:i18n`, `npm run lint:types`, `npx jest test/db test/orchestrator/trace-writer.test.ts`. | `package.json`, `package-lock.json`, `db/types.cds`, `db/schema.cds`, `db/labels.cds`, `db/_i18n/i18n.properties`, `srv/_i18n/i18n.properties`, `srv/orchestrator/trace-writer.ts`, `srv/orchestrator/posting-requests.ts`, `srv/ports/model.port.ts`, `srv/ports/posting.port.ts`, `srv/ports/agent.port.ts` | AC-3, AC-37 |
| 11 | main session (approved by the user on 2026-12-05) | Lint kit: add `'outcome'` to `enumElements` in `tools/lint/standards.config.mjs` line 111, and change no other line. Run `npm run lint:cds` and `npm run lint:selftest` after task 10, and commit it on its own. No other task touches `tools/lint/`. | `tools/lint/standards.config.mjs` | AC-1 |
| 12 | backend-developer | Pure policy modules exactly as in "Contract change". No CAP, no clock, no `Intl`, amounts as strings or integer cents. | `srv/policy/run-state.ts`, `srv/policy/accrual-entry.ts`, `srv/policy/number-check.ts` | AC-6, AC-7, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28 |
| 13 | backend-developer | Replay adapter, stored responses, model binder. Validate the JSON with zod on load. The adapter makes no other call and has no fallback. | `srv/adapters/model/replay.adapter.ts`, `srv/adapters/model/storyline-responses.json`, `srv/adapters/model/index.ts` | AC-9, AC-11, AC-12, AC-14, AC-23, AC-24 |
| 14 | backend-developer | Model-call wrapper and usage counter: canonical JSON and sha256 (`node:crypto`), `cds.log('model')`, the 15-second cancel by `AbortController` and a timer race (do not rely on the adapter honouring the signal), upsert of `ModelUsageStats` by run and consumer, phrasing with `checkPhrasing`. | `srv/orchestrator/model-calls.ts`, `srv/orchestrator/model-usage.ts` | AC-13, AC-19, AC-25, AC-32 |
| 15 | backend-developer | The two agents and their tools, as in the agents table. Entries are built by `buildAccrualEntry`, and the posting date by `lastDayOfPeriod(run.fiscalPeriod)`. The model view carries no IDs, keys, time stamps, amounts or snapshot data. | `srv/agents/tool-error.tool.ts`, `srv/agents/closing-advisor/closing-advisor.agent.ts`, `srv/agents/closing-advisor/list-closing-tasks.tool.ts`, `srv/agents/accruals/accruals.agent.ts`, `srv/agents/accruals/list-uninvoiced-receipts.tool.ts`, `srv/agents/accruals/build-accrual-entry.tool.ts`, `srv/agents/accruals/request-posting.tool.ts` | AC-6, AC-21, AC-22, AC-23, AC-24, AC-31 |
| 16 | backend-developer | Agent loop, permission gate (moved from `posting-requests.ts`, F-04 behaviour unchanged), activity writer, run and step state writers. Order per call: validate, permission, execute, validate output, trace, activity. Any failure stops the batch. Model-call failures write no trace event. | `srv/orchestrator/agent-loop.ts`, `srv/orchestrator/permission-gate.ts`, `srv/orchestrator/posting-requests.ts`, `srv/orchestrator/activity-writer.ts`, `srv/orchestrator/run-state.ts` | AC-15, AC-16, AC-17, AC-18, AC-20, AC-21, AC-22, AC-26, AC-29, AC-30, AC-34, AC-35, AC-36 |
| 17 | backend-developer | Run start, plan template, step runner. Steps 1 and 2 start together (`Promise.allSettled`). Every DB access goes through `inTransaction`, never the caller's transaction. `settled` resolves after both steps and the final `refreshRunStatus`, and logs instead of rejecting. Confirm the detached start with the `cds` MCP server (`cds.spawn` or `setImmediate`), and probe concurrent root transactions on in-memory SQLite. | `srv/orchestrator/run-start.ts`, `srv/orchestrator/plan-template.ts`, `srv/orchestrator/step-runner.ts` | AC-4, AC-5, AC-6, AC-8, AC-9, AC-10, AC-12, AC-27, AC-33, AC-35 |
| 18 | backend-developer | Run-state refresh after every decision: in `change()` of the F-04 lifecycle, call `refreshRunStatus(runId)` after `applyKeyFigureEvent`. No other lifecycle change. | `srv/orchestrator/proposal-lifecycle.ts` | AC-7, AC-28 |
| 19 | backend-developer | Gates and evidence. Run `npm run lint`, `npm test`, `git diff main --stat -- tools/lint`, the greps of AC-3 and AC-10, and the verification commands below. Read `git log main..HEAD --format=%s` and the branch name. Fix causes; never suppress a finding. | `docs/work/F-05/verification.md` | AC-1, AC-2, AC-3, AC-10, AC-38, AC-39 |
| 20 | backend-developer | Set the F-05 row in `docs/work/STATUS.md` to `Done` after verification passes. Keep the table format. | `docs/work/STATUS.md` | AC-39 |

Every criterion from AC-1 to AC-39 is covered by at least one task.

Owners: test-author 9 tasks (1 to 9), backend-developer 10 tasks (10, 12 to 20), main session 1 task (11). There is no UI task.

Order:

1. Tasks 1 to 9 run first and in parallel. They share only the helpers of task 2, so task 2 lands first, or tasks 4 to 8 import its helpers as written in this plan.
2. Then task 10, then task 11.
3. Then tasks 12 and 13 in parallel (no shared file).
4. Then 14, then 15, then 16, then 17 and 18, then 19 and 20.

Suggested commits:

- `test(orchestrator): add failing tests for the f-05 agent runtime`
- `feat(db): add tool call trace action and trace outcome`
- `chore(lint): check outcome as an enum element`
- `feat(policy): add run state, accrual entry and number check`
- `feat(srv): add model port and storyline replay adapter`
- `feat(agents): add closing advisor and accruals agents`
- `feat(orchestrator): start runs and run agent steps in a bounded loop`
- `docs(docs): record f-05 verification`

## Tests to write first

Every test name carries `(F-05 AC-n[, Rn])`. The rules:

- R4: AC-21 to AC-25
- R6: AC-17
- R7: AC-14, AC-16, AC-18 to AC-22, AC-26
- R8: AC-31
- R9: AC-15, AC-29, AC-30
- R13: AC-6, AC-7, AC-25, AC-34

Other conventions:

- Time is the clock `2026-10-31T10:00:00Z`, passed as `now`. Amounts are compared as exact strings or with `cents()`.
- Pure tests use no mocks (TEST-06).
- Port failures use `jest.spyOn(SimLedgerAdapter.prototype | SimClosingTaskAdapter.prototype, ...)`, restored after each test.
- Fake timers use `jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] })` and `advanceTimersByTimeAsync`, so that SQLite and CAP keep working.

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| Decision 5 | `test/policy/run-state.test.ts` | `stepOutcome`: failed gives `FAILED`; held 1 gives `NEEDS_DECISION`; held 0 gives `DONE`. `deriveRunStatus`: pending 1 with steps `[FAILED, NEEDS_DECISION]` gives `WAITING_FOR_DECISION`; pending 0 with `[FAILED, NEEDS_DECISION, NOT_STARTED×3]` gives `FAILED`; pending 0 with `[DONE, NEEDS_DECISION, …]` gives `RUNNING`; pending 0 with `[IN_PROGRESS, FAILED]` gives `RUNNING`; current `COMPLETED` stays `COMPLETED`; no step and pending 0 gives `RUNNING`. |
| AC-23, R4 | `test/policy/accrual-entry.test.ts` | `lastDayOfPeriod`: `10/2026` gives `2026-10-31`, `11/2026` gives `2026-11-30`, `02/2028` gives `2028-02-29`; `2026-10` throws. |
| AC-24, R4 | same | `buildAccrualEntry` of each of the 8 seed receipts (as port `Receipt`): lines `51000000` debit and `21900000` credit with the receipt amount unchanged, company code 1010, reference = purchase order, posting date `2026-10-31`. |
| AC-25, R4, R13 | `test/policy/number-check.test.ts` | Values `amount=48,200.00`, `limit=25,000.00`: `"{amount} EUR is above {limit} EUR"` gives `ok` and `"48,200.00 EUR is above 25,000.00 EUR"`; `"48,300.00 EUR is above the limit"` gives `ok: false` with `48,300.00`; `"Held on 2026-11-02"` gives `ok: false`. |
| AC-11 | `test/adapters/model/replay-adapter.test.ts` | Every stored response has consumer, step, call, and a `placeholder` text that names F-10. Keys are unique. The file holds the 6 responses of the contract table. |
| AC-12 | same | Two requests with the same key and different transcripts return the same selection. |
| AC-14, R7 | same | An adapter built without `ACCRUALS/2/3` rejects that key with `ModelCallError` whose text key is `model.replayMiss` and whose args name the agent, step 2 and call 3. |
| AC-23, AC-24, R4 | same | The raw file contains no `\d{4}-\d{2}-\d{2}`. It contains none of the 8 amounts, in neither `25000.00` nor `25,000.00` form. It contains no `51000000`, `21900000` or `1010`. |
| AC-13 | `test/orchestrator/model-calls.test.ts` | One log entry per call (spy on `cds.log('model')`) with consumer, step, call and a 64-character hex hash. The same request twice gives the same hash. |
| AC-19, R7 | same | Scripted model with a 16 s delay, closing advisor step: after 15 s step 1 is `FAILED`, there is one `FAILED` activity with the `model.timeout` text, and the run has no trace event by `AGENT_CLOSE_01`. |
| AC-25, R4, R13 | same | `callPhrasing` with the three scripted outputs: the first returns the substituted text; the second and third reject with `model.numberCheckFailed`. Trace count unchanged. |
| AC-32 | same | Three calls for one run and consumer give one usage row with `calls` 3 and tokens 0. |
| AC-4 | `test/orchestrator/run-start.test.ts` | Right after `startRun` resolves (before awaiting `settled`), no step is `DONE`, `NEEDS_DECISION` or `FAILED`. The run is `RUNNING`, `SIMULATED`, `CLOSE_STATUS`, `startedBy` `controller`, the snapshot parses to 1010 and 1710, `blockersAtStart` 5 and `blockersNow` 5. There is one `START_RUN` event by `controller`, `HUMAN`, with outcome null. |
| AC-5 | same | Exactly 5 steps, seqNo 1 to 5, with the titles and agent codes of AC-5 (step 5 `agent_code` null). |
| AC-33 | same | `SCRIPTED` missing, `''`, `maybe` and `false`: each rejects with `RequestError` 400 whose message contains `SCRIPTED` and `true`. Runs, steps and trace counts are unchanged. |
| AC-35 | same | `changeCounter` after `startRun` is lower than after `settled`. A spy on `applyKeyFigureEvent` is called for every step status change, activity entry and posting. |
| AC-15, R9 | `test/orchestrator/agent-loop.test.ts` | Scripted model: call 1 reads receipts, call 2 builds 8, call 3 requests 8 postings in one batch, call 4 is `FINAL`. A spy on `checkPermission` with action `POST_JOURNAL_ENTRY` is called 8 times. For call 3: 8 `TOOL_CALL` `SUCCEEDED`, 7 `POSTED` and 1 `APPROVAL_REQUESTED`, all by `AGENT_ACCR_01`. Documents are `0100000001` to `0100000007`. The usage `calls` is 4, not 11. |
| AC-16, R7 | same | `postJournalEntry` throws for reference `4500001003`. `0100000001` and `0100000002` exist; no request is made for `4500001004` to `4500001008`; there is no proposal. Call 3 gives 2 `SUCCEEDED`, 1 `FAILED` (text names `requestPosting`), and 2 `POSTED`. Step 2 is `FAILED`, with one `FAILED` activity. `postingsAuto` is 2. |
| AC-17, R6 | same | The port is restored and `runAgentStep` runs again for the same run and step. The run has exactly 7 documents and 1 proposal, and `0100000001` and `0100000002` each have one journal document. `postingsAuto` is 7. |
| AC-18, R7 | same | The model returns `listUninvoicedReceipts {}` on every call. The model is called 8 times. Step `FAILED`, with activity `model.iterationLimit` naming 8. There are 8 `TOOL_CALL` events and no other event by `AGENT_ACCR_01`. |
| AC-20, R7 | same | 4 calls of 9 s each, fake timers: step `FAILED` at 30 s, with activity `model.stepBudget` naming 30. The model is called 4 times, no call starts after 30 s, and there is no trace event for the budget. |
| AC-21, R4, R7 | same | `requestPosting` with an extra `amount: '48000.00'`, with `glAccount`, and with `postingDate` (three tests): one `TOOL_CALL` `FAILED`, step `FAILED`, no journal row and no proposal from that call. |
| AC-22, R4 | same | `buildAccrualEntry { materialDocument: '5000002999' }`: one `TOOL_CALL` `FAILED`, activity text with `tool.unknownReference`, step `FAILED`, nothing posted. |
| AC-29, R9 | same | Run started by a user with `['1710']`: the `listUninvoicedReceipts` spy is not called. There is exactly one event by `AGENT_ACCR_01` (`PERMISSION_DENIED`, `AGENT`) and no `TOOL_CALL`. The activity contains `R9` and the user side. Step `FAILED`, nothing posted. |
| AC-10 | same and `test/orchestrator/storyline-run.test.ts` | The accruals step with `ReplayModelAdapter` and with the scripted model of AC-15 gives the same steps, documents, proposal and figures. Both runs use the same `runAgentStep` export. |
| AC-6, R1, R5, R13 | `test/orchestrator/storyline-run.test.ts` | After `settled`: step 1 `DONE`, step 2 `NEEDS_DECISION`, steps 3 to 5 `NOT_STARTED`. `0100000001` to `0100000007` posted by `AGENT_ACCR_01`. One `PENDING` proposal `48200.00`, `OVER_LIMIT`, `isAnomaly` true. `postingsAuto` 7, `postingsApproved` 0, `blockersNow` 6, status `WAITING_FOR_DECISION`. |
| AC-7, R13 | same | `approveProposal` with `CONTROLLER` gives `0100000008`, `postingsAuto` 7, `postingsApproved` 1, run `RUNNING`. |
| AC-8 | same | Wall time from `startRun` to `settled` is under 15,000 ms. |
| AC-9 | same | `modelAdapters: { replay: new ReplayModelAdapter(), live: throwing }` gives the AC-6 outcome, and the throwing adapter has 0 calls. |
| AC-12 | same | After AC-7, a second `startRun` without a seed reload gives no `model.replayMiss` activity, documents `0100000009` to `0100000015`, and one `PENDING` 48,200.00 proposal of the second run. |
| AC-13 | same | Every model call logs one entry. Two runs on a freshly loaded seed (delete the first run's `sim.JournalEntries` rows, or redeploy) give the same hash sequence. |
| AC-14, R7 | same | Replay without `ACCRUALS/2/3`: step 2 `FAILED` with a `model.replayMiss` activity; no third adapter is called; no `sim.JournalEntries` row of the run; `TOOL_CALL` events of calls 1 and 2 (1 + 8) stay, and nothing else; step 1 `DONE`. |
| AC-24, R4 | same | Each of `0100000001` to `0100000007` has two lines `51000000` and `21900000` in 1010 with the amount of receipts `4500001001` to `4500001007` in order, and posting date `2026-10-31` (AC-23). |
| AC-31, R8 | same | Every request recorded by a recording wrapper around the replay adapter is serialised. None contains the run ID, the snapshot string or its parts as a JSON fragment, `\S+@\S+`, `2026-10-31T`, an idempotency key (`<runId>:`), or a UUID pattern. The only person names are seed owner names. |
| AC-32 | same | Usage rows of the run: `CLOSING_ADVISOR` calls 2, `ACCRUALS` calls 4, tokens 0. |
| AC-34, R13 | same | 10 activity entries: 7 `activity.posted`, 1 `activity.held`, 2 step results, each with its agent and `DONE`. Every number token of every text is a document number, a purchase order, a seed amount or a run count. |
| AC-36 | same | Trace: `START_RUN` (`controller`, `HUMAN`); 17 `TOOL_CALL` `SUCCEEDED` by `AGENT_ACCR_01`; 1 `TOOL_CALL` `SUCCEEDED` by `AGENT_CLOSE_01`; 7 `POSTED` and 1 `APPROVAL_REQUESTED` by `AGENT_ACCR_01`; `COMPLETE_STEP` for steps 1 and 2 by their agents; no `FAILED` outcome; no agent event with `HUMAN`. |
| AC-37 | same and `test/db/schema.test.ts` | `outcome` is set on every `TOOL_CALL` event and null on all others. The compiled model has `TraceAction` with `TOOL_CALL`, and `TraceEvents.outcome` typed `closeworkspace.TraceOutcome` with exactly `SUCCEEDED` and `FAILED`. The label is in `db/labels.cds` and the key is in the i18n file with `#XFLD` (the existing labels test covers this). |
| AC-26, R7 | `test/orchestrator/step-failures.test.ts` | `listUninvoicedReceipts` throws: step 2 `FAILED`, with a `FAILED` activity using the `tool.listUninvoicedReceipts` description. There is exactly one event by `AGENT_ACCR_01`: `TOOL_CALL` `FAILED` naming the tool. There is no journal row, no proposal, and `ACCRUALS` usage `calls` 1. Step 1 `DONE`, run `FAILED`. |
| AC-27 | same | `listClosingTasks` throws only for the agent: pass `ports: { closingTasks: failing }` to `startRun`. A spy on the shared adapter would also break the blocker recount of `applyKeyFigureEvent`. Step 1 `FAILED` with one `TOOL_CALL` `FAILED` by `AGENT_CLOSE_01`. Step 2 as in AC-6. Run `WAITING_FOR_DECISION`. |
| AC-28 | same | After AC-27, approval gives `0100000008`, `postingsApproved` 1, and run `FAILED`. |
| AC-30, R9 | same | Start with `companyCodes: []`. Both steps `FAILED`. The port spies are not called by the agents. There is one `PERMISSION_DENIED` per agent and no `TOOL_CALL`. Run `FAILED`. |
| AC-38 | `test/workspace-service-trace.test.ts` | After a storyline run, `PATCH` and `DELETE` on a `TOOL_CALL` event in `/odata/v4/workspace/TraceEvents` and `/odata/v4/governance/TraceEvents` answer 4xx, and the row is unchanged. |

## UI elements (UI work only)

None. F-05 builds no screen. INT-02, INT-03, INT-08 and INT-15 show its data.

## Decisions needed

Decisions already taken by the user in `spec.md`, section "Decisions". Items 1 to 3 below are deviations from `docs/architecture-spec.md` v0.4. They are recorded here and in the spec; the architecture specification is not edited.

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | Deviation, architecture 5.3: "the model receives the agent's task, the tool descriptions and the tool results so far, and returns either a tool call or a final result." | (a) One model iteration may return several tool calls; each is validated, permission-checked, executed and traced on its own, in order; the 30-second budget covers the step. | (a), spec decision 2 (user, 2026-12-05) |
| 2 | Deviation, AD-15: "Agent loops are built with LangGraph JS on the orchestration client of the SAP Cloud SDK for AI." Architecture 5.3: "The loop is a LangGraph JS graph on the orchestration client of the SAP Cloud SDK for AI (AD-15)." Architecture 5.4: "Access through the generative AI hub orchestration service using the SAP Cloud SDK for AI for JavaScript (`@sap-ai-sdk/orchestration`, and `@sap-ai-sdk/langchain` for the agent loops)." Risk T3: "If unstable, fall back to a hand-written loop on the orchestration client with structured output." | (b) `zod` only, and a hand-written bounded loop (the T3 fallback, here without the orchestration client). The SDK adapter comes in F-10 behind the same `ModelPort`. The hand-written stored responses are placeholders. | (b), spec decision 3 (user, 2026-12-05) |
| 3 | Deviation, architecture 5.4: "`ModelPort` is bound to a replay adapter that returns stored responses keyed by prompt hash. Stored responses are recorded from a successful rehearsal run that follows the storyline word for word." | (c) Key = agent, step number, call number within the step; the prompt hash is only logged; a miss fails the step. Responses are hand-written placeholders until F-10 records them. | (c), spec decision 4 (user, 2026-12-05) |
| 4 | Lint kit: add `'outcome'` to `enumElements` (CDS-10) in `tools/lint/standards.config.mjs`. Without it, lint passes and the element is still enum-typed, but the kit does not enforce it. With it, AC-1's "`git diff main --stat -- tools/lint` prints nothing" no longer holds: the diff shows one line. That needs an amendment of AC-1 like F-04's. | (a) Approve: task 11 runs (main session, one line, own commit), and AC-1 is read as "only `standards.config.mjs`, one line". (b) Do not approve: skip task 11; AC-1 stays as written. | (a), user 2026-12-05. Task 11 runs; AC-1 amended in spec. |
| 5 | New dependency `zod`. | (a) `zod@^4` in `dependencies`, nothing else. | (a), spec decision 3 (user, 2026-12-05) |
| 6 | When a model call counts in `ModelUsageStats`. AC-32 says "calls equal to the number of stored responses consumed". Spec scope says "Every model call increments the usage row". The two differ for a replay miss or a timeout. | (a) Count a call when the port returns a response (a miss or timeout is not counted), which matches AC-32 and AC-26 (`ACCRUALS` calls 1). (b) Count every attempt. | (a), user 2026-12-05. Spec scope amended. |

No entry in `docs/deviations.md` is planned. That log is for suppressed Must rules of the development standards, and these deviations are from the architecture specification. If the user wants them logged there too, add a row per item 1 to 3 in task 19.

## Verification

Commands that prove the work:

- `npx jest test/policy test/adapters/model`
- `npx jest test/orchestrator test/workspace-service-trace.test.ts`
- `npx jest test/db`
- `npm test`
- `npm run lint`
- `npm run lint:selftest`
- `npx cds compile srv --to csn`
- `git diff main --stat -- tools/lint`
- `git diff main -- package.json`
- `git grep -n -E "@sap-ai-sdk|@langchain|langchain" -- srv test package.json` (AC-3, prints nothing)
- `git grep -n -E "adapters/model|ReplayModelAdapter|replay" -- srv/agents srv/orchestrator` (AC-10: only the `bindModelPort` and `defaultModelAdapters` import in `run-start.ts`)
- `git grep -n -E "@sap/cds|Date\.now|new Date\(|Math\.random|process\.env|console\." -- srv/policy srv/impact` (prints nothing)
- `git grep -n "TraceEvents" -- srv` (inserts only in `trace-writer.ts`)
- `git log main..HEAD --format=%s` and `git branch --show-current`

## Tests written

Written by test-author on 2026-12-05 (tasks 1 to 9). Run: `npx jest test/policy test/adapters/model test/orchestrator test/db test/workspace-service-trace.test.ts`.

Helpers (task 2): `test/helpers/scripted-model.ts` (scripted, throwing and recording ModelPort doubles, storyline selections) and `test/helpers/agent-run.ts` (startTestRun, createPlannedRun, readers, textPattern, fake-clock and log-capture helpers). The plan named `test/helpers/close-run.ts` for startTestRun; it went into a new file because close-run.ts is imported by the F-04 tests, which would stop compiling while srv/orchestrator/run-start.ts does not exist.

Existing tests changed (task 9): `test/db/schema.test.ts` (TraceAction row gains TOOL_CALL, new ENUMS row TraceEvents.outcome, `outcome` in CODE_ELEMENTS, two F-05 AC-37 tests) and `test/db/labels.test.ts` (one F-05 AC-37 test for the outcome label).

Every test file was also type-checked against stubs with the exact signatures of "Contract change" (in a scratch copy, not in the repository): no type error in any test, so the only current failure is the missing module or the missing model element.

Names below are as declared; `it.each` and `describe.each` rows expand at run time (about 270 tests in total).

| File | Test | Criterion | Current result |
|---|---|---|---|
| `test/policy/run-state.test.ts` | ends a step with a failed tool call as FAILED | AC-26, R7 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | ends a finished step with one held proposal as NEEDS_DECISION | AC-6, R13 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | ends a finished step without a held proposal as DONE | AC-6, R13 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | waits for a decision while a proposal is pending after steps 1 and 2 | AC-6, R13 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | waits for a decision while a proposal is pending although step 1 failed | AC-27 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | waits for a decision while a proposal is pending and another step is still in progress | AC-27 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | fails the run once nothing is pending and step 1 had failed | AC-28 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | fails the run when step 2 failed, step 1 is done and nothing is pending | AC-26, R7 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | keeps the run RUNNING while an independent step is still in progress next to a failed one | AC-27 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | returns to RUNNING after the approval when nothing is pending and no step failed | AC-7, R13 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | never makes a run with a failed step COMPLETED | AC-28 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | keeps a COMPLETED run COMPLETED | AC-7 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | gives RUNNING for a run without steps and without pending proposals | AC-4 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/run-state.test.ts` | gives the same status for the same input on repeated calls | AC-27 | fails: module srv/policy/run-state missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | gives the last day of period %s as %s | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | gives 2026-02-28 for 02/2026, a year without 29 February | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | gives 2026-12-31 for 12/2026, the last period of the year | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | refuses a period that is not MM/YYYY | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | reads the eight seeded receipts of 1010, 10/2026 | AC-24, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | debits 51000000 and credits 21900000 with the unchanged amount of receipt %s | AC-24, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | takes company code, reference, supplier, currency and sources of receipt %s unchanged | AC-24, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | dates receipt %s on 2026-10-31, the last day of the period, not on its receipt date | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | dates the entry by the given period: 11/2026 gives 2026-11-30 | AC-23, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | keeps the amount 48200.00 of receipt 4500001008 above the limit unchanged | AC-24, R4 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/accrual-entry.test.ts` | gives the same entry for the same receipt on repeated calls | AC-17, R6 | fails: module srv/policy/accrual-entry missing (TS2307) |
| `test/policy/number-check.test.ts` | finds formatted amounts as one token each | AC-25, R4 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | finds no token in a text without digits | AC-25, R4 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | substitutes the placeholders amount and limit after generation | AC-25, R4, R13 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | rejects an output with the amount 48,300.00 that is not in the input data | AC-25, R4, R13 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | rejects an output with the date 2026-11-02 that is not in the input data | AC-25, R4, R13 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | accepts a figure that is one of the input values | AC-25, R4, R13 | fails: module srv/policy/number-check missing (TS2307) |
| `test/policy/number-check.test.ts` | accepts a number that the instruction contains | AC-25, R4, R13 | fails: module srv/policy/number-check missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | identifies every stored response by agent, step number and call number | AC-11 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | marks every stored response as a hand-written placeholder to be replaced in F-10 | AC-11 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | holds each key once | AC-11 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | holds exactly the six responses of steps 1 and 2 | AC-11 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | builds all eight entries by material document reference in one batch in accruals call 2 | AC-11, R4 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | requests all eight postings by material document reference in one batch in accruals call 3 | AC-11, R4 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | contains no date | AC-23, R4 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | contains neither %s nor %s, an amount of a seeded receipt | AC-24, R4 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | contains no account or company code %s | AC-24, R4 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | answers accruals call 1 with the stored read of the receipts | AC-11 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | returns the same selection for the same key whatever the transcript holds | AC-12 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | reports 0 input and 0 output tokens | AC-32 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | rejects a key without stored response as a replay miss naming agent, step 2 and call 3 | AC-14, R7 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/adapters/model/replay-adapter.test.ts` | rejects call 5 of the accruals step without falling back to another stored response | AC-14, R7 | fails: srv/adapters/model/replay.adapter and srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | writes one log entry per model call | AC-13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | logs agent, step number, call number and a 64-character hex prompt hash | AC-13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | logs the same hash for the same request twice | AC-13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | logs another hash for another prompt | AC-13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | does not let the key select the hash: the same prompt under another call number gives the same hash | AC-13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | keeps one usage row for the run and consumer ACCRUALS | AC-32 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | counts 3 calls for three answered calls | AC-32 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | counts 0 input and 0 output tokens in scripted mode | AC-32 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | does not count a call that returns no response | AC-32, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | writes no trace event for a model call | AC-32 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | returns "48,200.00 EUR is above 25,000.00 EUR" for the placeholders amount and limit | AC-25, R4, R13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | rejects "48,300.00 EUR is above the limit" as a failed call | AC-25, R4, R13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | rejects "Held on 2026-11-02" as a failed call | AC-25, R4, R13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | sends the placeholder names, never their values, to the model | AC-25, R4 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | writes no trace event for the rejections | AC-25, R13 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | keeps step 1 IN_PROGRESS before 15 seconds have passed | AC-19, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | cancels the call at 15 seconds and ends step 1 FAILED | AC-19, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | makes no second model call after the timeout | AC-19, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | writes one FAILED activity entry with the timeout text | AC-19, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | writes no trace event for the timeout | AC-19, R7 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/model-calls.test.ts` | does not count the timed-out call as model usage | AC-32 | fails: srv/orchestrator/model-calls, step-runner, srv/ports/model.port missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | returns before any agent step has ended | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | stores the run with status RUNNING | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | stores mode SIMULATED from the setting MODE and scenario CLOSE_STATUS | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | stores company code 1010, period 10/2026 and the goal text | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | stores startedBy controller | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | stores a permission snapshot of controller with company codes 1010 and 1710 | AC-4, R9 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | counts 5 blockers at start and now: 5 of 42 closing tasks open | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | writes one START_RUN event by controller with actor type HUMAN and no outcome | AC-4 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | creates exactly five plan steps with seqNo 1 to 5 | AC-5 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | titles the steps Read closing task list, Post accruals, Reconcile intercompany, Match unapplied cash, Summarise close status | AC-5 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | assigns CLOSING_ADVISOR, ACCRUALS, INTERCOMPANY, CASH_MATCHING and no agent to steps 1 to 5 | AC-5 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | is higher after the agent work than when the start returns | AC-35 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | is raised once for each of the 7 automatic postings | AC-35 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | is raised for every step status change and every activity entry: at least 4 step changes and 10 entries | AC-35 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | refuses the start with status 400 | AC-33 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | names the setting SCRIPTED and says to set it to true | AC-33 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/run-start.test.ts` | creates no run, no plan step and no trace event | AC-33 | fails: srv/orchestrator/run-start missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | runs 8 separate permission checks for the 8 posting requests | AC-15, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes 8 TOOL_CALL events SUCCEEDED for the posting requests of the batch | AC-15, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes 7 POSTED and 1 APPROVAL_REQUESTED events by AGENT_ACCR_01 | AC-15, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes every agent event with actor type AGENT | AC-15, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | posts documents 0100000001 to 0100000007 | AC-15, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | counts 4 model calls, one per iteration and not one per tool call | AC-15 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends step 2 NEEDS_DECISION with the 48,200.00 EUR proposal pending | AC-15, R13 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | keeps documents 0100000001 and 0100000002 posted | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | does not request receipts 4500001004 to 4500001008 | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | creates no proposal | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes 2 TOOL_CALL events SUCCEEDED and 1 FAILED for the posting requests | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes 2 POSTED events and no event for calls 4 to 8 | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends step 2 FAILED | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes exactly one FAILED activity entry, in plain language | AC-16, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | counts postingsAuto 2 | AC-16, R7, R13 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | has exactly 7 documents for the run | AC-17, R6 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | does not post 0100000001 and 0100000002 twice | AC-17, R6 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | has exactly 1 proposal for the run | AC-17, R6 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | counts postingsAuto 7 | AC-17, R6 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | makes no 9th model call | AC-18, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends the step FAILED | AC-18, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes a FAILED activity entry naming the limit of 8 | AC-18, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes 8 TOOL_CALL events and no event for the limit | AC-18, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | keeps the step IN_PROGRESS before 30 seconds have passed | AC-20, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends the step FAILED when 30 seconds have passed | AC-20, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | calls the model 4 times and starts no call after 30 seconds | AC-20, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes a FAILED activity entry naming the budget of 30 seconds | AC-20, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes no trace event for the budget: only the TOOL_CALL events of the three answered calls | AC-20, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | rejects the tool call by validation with one TOOL_CALL event FAILED | AC-21, R4, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends the step FAILED with a plain-language activity entry | AC-21, R4, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | creates no journal line and no proposal | AC-21, R4, R7 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | rejects the call as unknown reference with one TOOL_CALL event FAILED | AC-22, R4 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | names the unknown reference 5000002999 in the FAILED activity entry | AC-22, R4 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends the step FAILED | AC-22, R4 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | posts nothing | AC-22, R4 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | denies the read of the receipts before the port is called | AC-29, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes exactly one event by AGENT_ACCR_01: PERMISSION_DENIED with actor type AGENT | AC-29, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes no TOOL_CALL event for the denied call | AC-29, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | writes a FAILED activity entry naming R9 and the user side | AC-29, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | ends the step FAILED and posts nothing | AC-29, R9 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | gives the same steps, documents, proposal and key figures with both models | AC-10 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/agent-loop.test.ts` | gives the outcome of AC-6 for the accruals step: 7 documents and the 48,200.00 EUR proposal | AC-10, R13 | fails: srv/orchestrator/step-runner, replay.adapter, model.port missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | ends step 1 DONE, step 2 NEEDS_DECISION and leaves steps 3, 4 and 5 NOT_STARTED | AC-6, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | posts documents 0100000001 to 0100000007 | AC-6, R1 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | posts every journal line with poster AGENT_ACCR_01 | AC-6, R9 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly | AC-6, R1, R5, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | counts postingsAuto 7, postingsApproved 0 and blockersNow 6 | AC-6, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | leaves the run WAITING_FOR_DECISION | AC-6, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | ends the agent work in under 15 seconds | AC-8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | never calls the second model adapter registered next to the replay adapter | AC-9 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | posts %s for receipt %s: 51000000 debit and 21900000 credit of %s EUR in 1010 | AC-24, R4 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | dates every journal line 2026-10-31, the last day of period 10/2026 | AC-23, R4 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sends no permission snapshot and no part of it to the model | AC-31, R8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sends no e-mail address to the model | AC-31, R8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sends no run ID, idempotency key or other generated key to the model | AC-31, R8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sends no time stamp to the model | AC-31, R8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sends no person name to the model other than the demo owner names of the seed | AC-31, R8 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | keeps one usage row for CLOSING_ADVISOR with 2 calls and one for ACCRUALS with 4 calls, tokens 0 | AC-32 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes 10 activity entries, each DONE | AC-34, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes 7 posting entries, 1 proposal entry and 1 step result by ACCRUALS | AC-34, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes 1 step result by CLOSING_ADVISOR | AC-34, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | puts no figure into an activity text that is not in the ledger or the run | AC-34, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes START_RUN by controller with actor type HUMAN | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes 17 TOOL_CALL events SUCCEEDED by AGENT_ACCR_01: 1 read of receipts, 8 builds, 8 posting requests | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes one TOOL_CALL event SUCCEEDED by AGENT_CLOSE_01 for its read of the closing task list | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes 7 POSTED and 1 APPROVAL_REQUESTED events by AGENT_ACCR_01 | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes COMPLETE_STEP for step 1 by AGENT_CLOSE_01 and for step 2 by AGENT_ACCR_01 | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes no TOOL_CALL event FAILED | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes no agent event with actor type HUMAN | AC-36 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sets the outcome on every TOOL_CALL event and leaves it empty on every other event | AC-37 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | posts document 0100000008 | AC-7, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | counts postingsAuto 7 and postingsApproved 1: 8 postings, 7 without a human decision | AC-7, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | sets the run back to RUNNING: nothing pending, no failed step | AC-7, R13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | has no replay miss although the tool results hold other document numbers | AC-12 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | posts documents 0100000009 to 0100000015 for the second run | AC-12 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | holds one PENDING proposal of 48,200.00 EUR in the second run | AC-12 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes one log entry with a hash for each of the 6 model calls | AC-13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | names the agent in each log entry: 2 for CLOSING_ADVISOR and 4 for ACCRUALS | AC-13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | gives the same hashes in both runs | AC-13 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | ends step 2 FAILED | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | writes an activity entry stating that no stored response exists for that call | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | calls no other model adapter | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | makes no posting | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | keeps the 9 TOOL_CALL events of calls 1 and 2 and writes no event for the miss | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/storyline-run.test.ts` | still ends step 1 DONE | AC-14, R7 | fails: replay.adapter, run-start missing (TS2307) |
| `test/orchestrator/step-failures.test.ts` | ends step 2 FAILED | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | writes a FAILED activity entry that the receipts without invoice could not be read | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | writes exactly one event by AGENT_ACCR_01: a TOOL_CALL event FAILED naming the receipts tool | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | creates no journal line and no proposal | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | makes no further model call for step 2: ACCRUALS usage counts 1 call | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | still ends step 1 DONE | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | fails the run: nothing pending, one step failed | AC-26, R7 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | ends step 1 FAILED | AC-27 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | writes one TOOL_CALL event FAILED by AGENT_CLOSE_01 and no other event by it | AC-27 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | lets step 2 finish NEEDS_DECISION with the 48,200.00 EUR proposal pending | AC-27 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | posts the 7 accruals of step 2 | AC-27 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | keeps the run WAITING_FOR_DECISION, not FAILED | AC-27 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | approves it as document 0100000008 | AC-28 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | counts postingsApproved 1 | AC-28 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | then fails the run: nothing pending, step 1 failed | AC-28 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | ends steps 1 and 2 FAILED | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | makes no port read or write for the agents | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | writes one PERMISSION_DENIED event per agent | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | writes no TOOL_CALL event | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | posts nothing | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/orchestrator/step-failures.test.ts` | fails the run | AC-30, R9 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/workspace-service-trace.test.ts` | answers PATCH on a TOOL_CALL event with 4xx and leaves the event unchanged | AC-38 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/workspace-service-trace.test.ts` | answers DELETE on a TOOL_CALL event with 4xx and keeps the event | AC-38 | fails: run-start missing (TS2307, via test/helpers/agent-run.ts) |
| `test/db/schema.test.ts` | adds TOOL_CALL to TraceAction | AC-37 | fails: TraceAction has no TOOL_CALL, TraceEvents has no outcome |
| `test/db/schema.test.ts` | types TraceEvents.outcome with the enum TraceOutcome of exactly SUCCEEDED and FAILED | AC-37 | fails: TraceAction has no TOOL_CALL, TraceEvents has no outcome |
| `test/db/labels.test.ts` | labels TraceEvents.outcome with an i18n key that has an #XFLD comment | AC-37 | fails: TraceEvents.outcome has no label |

Manual checks: none. AC-1, AC-3, AC-39 and the git grep of AC-10 are commands of task 19, not tests.
