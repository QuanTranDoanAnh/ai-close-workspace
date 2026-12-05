---
id: F-05
verdict: PASS
verified-against: feature/20261205_03_orchestrator-and-replay @ 1ce6144
date: 2026-12-05
---

# Verification of F-05

Gates and evidence of plan task 19, run at 1ce6144. The F-05 branch was opened on the F-04 branch, and F-04 is not yet merged into `main`. Therefore `main..HEAD` holds the F-04 commits as well. Where a diff against `main` mixes both items, the diff against the F-04 tip `ef39020` is given next to it. Test paths below are under `test/`; "storyline" is `test/orchestrator/storyline-run.test.ts`, "agent-loop" is `test/orchestrator/agent-loop.test.ts`, "step-failures" is `test/orchestrator/step-failures.test.ts`, "model-calls" is `test/orchestrator/model-calls.test.ts`, "run-start" is `test/orchestrator/run-start.test.ts`.

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | Met | `npm run lint`: all nine steps `pass` (es, format, types, cds, files, fiori, i18n, btp, ui5), exit 0. `git diff main -- srv test \| grep -E "^\+.*(eslint-disable\|ts-ignore\|ts-expect-error\|ts-nocheck)"` prints nothing. `git diff main --stat -- tools/lint` prints `tools/lint/standards.config.mjs \| 2 +-` (`1 file changed, 1 insertion(+), 1 deletion(-)`). The one changed line is `enumElements` (line 111). Against `main` it adds `'actionName'` (F-04, approved in F-04 open question 12) and `'outcome'`. `git diff ef39020 --stat -- tools/lint` gives the same one line. There the only F-05 change is `'outcome'`, which the user approved on 2026-12-05 (own commit f1b1c42 `chore(lint): check outcome as an enum element`). `npm run lint:selftest`: `self-test passed`. |
| AC-2 | Met | `npm test`: `Test Suites: 36 passed, 36 total`, `Tests: 691 passed, 691 total`, exit 0. The F-01 to F-04 suites are among the 36. 191 test declarations carry `(F-05 AC-n ...)` in 13 files (`git grep -c "F-05 AC-" -- test`). Rule-bearing tests carry the rule ID (see Behavioural rules). |
| AC-3 | Met | `git grep -n -E "@sap-ai-sdk\|@langchain\|langchain" -- srv test package.json` prints nothing (exit 1). `git diff ef39020 -- package.json` adds only `"zod": "^4.6.7"` in `dependencies` (commit a700281). `git diff main -- package.json` also shows the `[development]` mocked-auth profile, which came from F-04 commit c1f2c03 and is not a dependency. |
| AC-4 | Met | run-start:44 `returns before any agent step has ended`, :48 `RUNNING`, :52 `mode SIMULATED ... scenario CLOSE_STATUS`, :56, :64 `startedBy controller`, :68 `permission snapshot of controller with company codes 1010 and 1710 (F-05 AC-4, R9)`, :74 `counts 5 blockers at start and now: 5 of 42 closing tasks open`, :78 `writes one START_RUN event by controller with actor type HUMAN and no outcome`. |
| AC-5 | Met | run-start:85 `creates exactly five plan steps with seqNo 1 to 5`, :89 (the five titles), :93 `assigns CLOSING_ADVISOR, ACCRUALS, INTERCOMPANY, CASH_MATCHING and no agent to steps 1 to 5`. |
| AC-6 | Met | storyline:94 `ends step 1 DONE, step 2 NEEDS_DECISION and leaves steps 3, 4 and 5 NOT_STARTED (F-05 AC-6, R13)`, :98 `posts documents 0100000001 to 0100000007`, :102 poster `AGENT_ACCR_01`, :107 `holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly`, :115 `counts postingsAuto 7, postingsApproved 0 and blockersNow 6`, :120 `leaves the run WAITING_FOR_DECISION`. Pure: test/policy/run-state.test.ts:11, :15, :21. |
| AC-7 | Met | storyline:313 `posts document 0100000008`, :317 `counts postingsAuto 7 and postingsApproved 1: 8 postings, 7 without a human decision`, :322 `sets the run back to RUNNING`. Pure: run-state.test.ts:55. Code: `refreshRunStatus` is called in the F-04 lifecycle (task 18, srv/orchestrator/proposal-lifecycle.ts). |
| AC-8 | Met | storyline:124 `ends the agent work in under 15 seconds (F-05 AC-8)`. |
| AC-9 | Met | storyline:85-91 registers `live = throwingModel()` next to the replay adapter (`modelAdapters: { replay, live }`). The AC-6 assertions :94 to :120 run on that same run, and :128 is `never calls the second model adapter registered next to the replay adapter`. |
| AC-10 | Met | agent-loop:437 `gives the same steps, documents, proposal and key figures with both models` (replay adapter against `storylineModel()`, a scripted double built only on `ModelPort`), :441 `gives the outcome of AC-6 for the accruals step`. `git grep -n -E "adapters/model\|ReplayModelAdapter\|replay" -- srv/agents srv/orchestrator` prints only srv/orchestrator/run-start.ts:10 (`bindModelPort, defaultModelAdapters`) and :11 (`type ModelAdapters`). The other model references in srv/agents and srv/orchestrator are `ModelPort` types from `../ports/model.port` (agent-loop.ts:12, model-calls.ts:14-19, step-runner.ts:14, run-start.ts:16). test/ports/ports.test.ts:151 `declares ModelPort only in srv/ports/model.port.ts (F-03 AC-3, F-05 AC-10)`. |
| AC-11 | Met | test/adapters/model/replay-adapter.test.ts:42 `identifies every stored response by agent, step number and call number`, :50 `marks every stored response as a hand-written placeholder to be replaced in F-10`, :58 `holds each key once`, :63 `holds exactly the six responses of steps 1 and 2`. |
| AC-12 | Met | storyline:333 `has no replay miss although the tool results hold other document numbers`, :339 `posts documents 0100000009 to 0100000015 for the second run`, :351 `holds one PENDING proposal of 48,200.00 EUR in the second run`. replay-adapter.test.ts:108 `returns the same selection for the same key whatever the transcript holds`. |
| AC-13 | Met | storyline:374 `writes one log entry with a hash for each of the 6 model calls`, :378 (2 for CLOSING_ADVISOR, 4 for ACCRUALS), :383 `gives the same hashes in both runs`. model-calls:57, :63 (agent, step number, call number, 64-character hex hash), :72, :82, :92. |
| AC-14 | Met | storyline:403 `ends step 2 FAILED (F-05 AC-14, R7)`, :407 `writes an activity entry stating that no stored response exists for that call`, :413 `calls no other model adapter`, :417 `makes no posting`, :422 `keeps the 9 TOOL_CALL events of calls 1 and 2 and writes no event for the miss`, :427 `still ends step 1 DONE`. replay-adapter.test.ts:124, :134. |
| AC-15 | Met | agent-loop:105 `runs 8 separate permission checks for the 8 posting requests (F-05 AC-15, R9)`, :109 8 `TOOL_CALL` `SUCCEEDED`, :113 7 `POSTED` and 1 `APPROVAL_REQUESTED` by `AGENT_ACCR_01`, :117 actor type `AGENT`, :121 documents `0100000001` to `0100000007`, :125 `counts 4 model calls, one per iteration and not one per tool call`, :130. |
| AC-16 | Met | agent-loop:150 `keeps documents 0100000001 and 0100000002 posted (F-05 AC-16, R7)`, :154 `does not request receipts 4500001004 to 4500001008`, :158 `creates no proposal`, :162 `2 TOOL_CALL events SUCCEEDED and 1 FAILED`, :169 `2 POSTED events and no event for calls 4 to 8`, :174 step `FAILED`, :178 `exactly one FAILED activity entry, in plain language`, :185 `counts postingsAuto 2`. |
| AC-17 | Met | agent-loop:194 `has exactly 7 documents for the run (F-05 AC-17, R6)`, :198 `does not post 0100000001 and 0100000002 twice`, :205 one proposal, :209 `counts postingsAuto 7`. Pure: test/policy/accrual-entry.test.ts:115. |
| AC-18 | Met | agent-loop:227 `makes no 9th model call (F-05 AC-18, R7)`, :231 step `FAILED`, :235 `writes a FAILED activity entry naming the limit of 8`, :242 `writes 8 TOOL_CALL events and no event for the limit`. |
| AC-19 | Met | model-calls:211 `keeps step 1 IN_PROGRESS before 15 seconds have passed`, :215 `cancels the call at 15 seconds and ends step 1 FAILED (F-05 AC-19, R7)`, :219, :223 `one FAILED activity entry with the timeout text`, :230 `writes no trace event for the timeout`. |
| AC-20 | Met | agent-loop:275 `keeps the step IN_PROGRESS before 30 seconds have passed`, :279 `ends the step FAILED when 30 seconds have passed (F-05 AC-20, R7)`, :283 `calls the model 4 times and starts no call after 30 seconds`, :288 `naming the budget of 30 seconds`, :295 `writes no trace event for the budget`. |
| AC-21 | Met | agent-loop:327 `rejects the tool call by validation with one TOOL_CALL event FAILED (F-05 AC-21, R4, R7)`, :332 plain-language entry, :339 `creates no journal line and no proposal`. The test file runs the case for amount, account and posting date. |
| AC-22 | Met | agent-loop:359 `rejects the call as unknown reference with one TOOL_CALL event FAILED (F-05 AC-22, R4)`, :364 `names the unknown reference 5000002999`, :370 step `FAILED`, :374 `posts nothing`. |
| AC-23 | Met | test/policy/accrual-entry.test.ts:36 `gives the last day of period %s as %s (F-05 AC-23, R4)` with `10/2026` gives `2026-10-31`, `11/2026` gives `2026-11-30`, `02/2028` gives `2028-02-29`. Also :40, :44, :48, :92, :98. storyline:153 `dates every journal line 2026-10-31`. replay-adapter.test.ts:85 `contains no date`. |
| AC-24 | Met | storyline:134 `posts %s for receipt %s: 51000000 debit and 21900000 credit of %s EUR in 1010 (F-05 AC-24, R4)`, run for the seven receipts. replay-adapter.test.ts:90 (no seeded amount in the stored file), :97 `contains no account or company code %s`. accrual-entry.test.ts:54, :68, :78, :106. |
| AC-25 | Met | model-calls:148 `returns "48,200.00 EUR is above 25,000.00 EUR" for the placeholders amount and limit (F-05 AC-25, R4, R13)`, :153 rejects `48,300.00`, :159 rejects `Held on 2026-11-02`, :165 `sends the placeholder names, never their values`, :174 `writes no trace event for the rejections`. Pure: test/policy/number-check.test.ts:7 to :39. |
| AC-26 | Met | step-failures:48 `ends step 2 FAILED (F-05 AC-26, R7)`, :52 `receipts without invoice could not be read`, :58 `writes exactly one event by AGENT_ACCR_01: a TOOL_CALL event FAILED naming the receipts tool`, :63 no journal line or proposal, :68 `ACCRUALS usage counts 1 call`, :72 `still ends step 1 DONE`, :76 `fails the run`. Pure: run-state.test.ts:7, :45. |
| AC-27 | Met | step-failures:92 step 1 `FAILED`, :96 `writes one TOOL_CALL event FAILED by AGENT_CLOSE_01 and no other event by it`, :102 step 2 `NEEDS_DECISION` with the 48,200.00 EUR proposal, :107 the 7 accruals, :111 `keeps the run WAITING_FOR_DECISION, not FAILED`. Pure: run-state.test.ts:27, :33, :49, :76. |
| AC-28 | Met | step-failures:123 `approves it as document 0100000008`, :127 `counts postingsApproved 1`, :131 `then fails the run: nothing pending, step 1 failed`. Pure: run-state.test.ts:39, :61. |
| AC-29 | Met | agent-loop:395 `denies the read of the receipts before the port is called (F-05 AC-29, R9)`, :399 `exactly one event by AGENT_ACCR_01: PERMISSION_DENIED with actor type AGENT`, :404 `no TOOL_CALL event`, :408 `naming R9 and the user side`, :415 `ends the step FAILED and posts nothing`. |
| AC-30 | Met | step-failures:182 `ends steps 1 and 2 FAILED (F-05 AC-30, R9)`, :186 `makes no port read or write for the agents`, :190 `one PERMISSION_DENIED event per agent`, :195 `no TOOL_CALL event`, :199, :203 `fails the run`. |
| AC-31 | Met | storyline:158 `sends no permission snapshot and no part of it to the model (F-05 AC-31, R8)`, :167 no e-mail address, :173 `no run ID, idempotency key or other generated key`, :181 `no time stamp`, :187 `no person name ... other than the demo owner names of the seed`. |
| AC-32 | Met | storyline:198 `keeps one usage row for CLOSING_ADVISOR with 2 calls and one for ACCRUALS with 4 calls, tokens 0`. model-calls:114, :118, :122, :127 `does not count a call that returns no response (F-05 AC-32, R7)` (plan decision 6), :132, :234. replay-adapter.test.ts:119. |
| AC-33 | Met | run-start:146 `refuses the start with status 400 (F-05 AC-33)`, :150 `names the setting SCRIPTED and says to set it to true`, :156 `creates no run, no plan step and no trace event`. The cases are missing, empty, `maybe` and `false`. |
| AC-34 | Met | storyline:213 `writes 10 activity entries, each DONE (F-05 AC-34, R13)`, :219 (7 posting, 1 proposal, 1 step result by ACCRUALS), :230 (1 step result by CLOSING_ADVISOR), :236 `puts no figure into an activity text that is not in the ledger or the run`. The AC-16 case is agent-loop:178 `writes exactly one FAILED activity entry`. |
| AC-35 | Met | run-start:113 `is higher after the agent work than when the start returns`, :117 `is raised once for each of the 7 automatic postings`, :121 `is raised for every step status change and every activity entry: at least 4 step changes and 10 entries`. |
| AC-36 | Met | storyline:255 `START_RUN by controller with actor type HUMAN`, :261 `17 TOOL_CALL events SUCCEEDED by AGENT_ACCR_01: 1 read of receipts, 8 builds, 8 posting requests`, :269 `one TOOL_CALL event SUCCEEDED by AGENT_CLOSE_01 for its read of the closing task list`, :275 7 `POSTED` and 1 `APPROVAL_REQUESTED`, :280 `COMPLETE_STEP` for steps 1 and 2, :287 `no TOOL_CALL event FAILED`, :291 `no agent event with actor type HUMAN`. |
| AC-37 | Met | test/db/schema.test.ts:199 `adds TOOL_CALL to TraceAction`, :203 `types TraceEvents.outcome with the enum TraceOutcome of exactly SUCCEEDED and FAILED`; test/db/labels.test.ts:85 `labels TraceEvents.outcome with an i18n key that has an #XFLD comment`; storyline:297 `sets the outcome on every TOOL_CALL event and leaves it empty on every other event`. Files: db/types.cds:111 (`TOOL_CALL`), :114-117 (`TraceOutcome`); db/schema.cds:157; db/labels.cds:135; db/_i18n/i18n.properties:256-257. `npx cds compile srv --to csn`: exit 0. |
| AC-38 | Met | test/workspace-service-trace.test.ts:35 `answers PATCH on a TOOL_CALL event with 4xx and leaves the event unchanged (F-05 AC-38)` and :42 `answers DELETE on a TOOL_CALL event with 4xx and keeps the event`. Both run under `describe.each` for `WorkspaceService` and `GovernanceService`. `git grep -n "TraceEvents" -- srv`: srv/governance-service.cds:7 and srv/workspace-service.cds:13 (both `@readonly`), srv/orchestrator/trace-writer.ts:9. |
| AC-39 | Partly met (STATUS open) | `git log main..HEAD --format=%s`: 15 subjects (8 from F-04, 7 from F-05). Each is accepted by `node tools/lint/check-commit-msg.mjs` with exit 0. A control subject `Bad Subject here` is rejected with exit 1. `git branch --show-current`: `feature/20261205_03_orchestrator-and-replay`, which follows GIT-02. The F-05 row in docs/work/STATUS.md:17 reads `In progress`. Task 20 sets it to `Done` after this verification. |

Criteria met: 38 of 39; AC-39 waits for task 20 (STATUS row).

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R4 | agent-loop:327 to :374 (AC-21, AC-22); accrual-entry.test.ts:36 to :106; replay-adapter.test.ts:69 to :97; storyline:134, :153; model-calls:148 to :165; number-check.test.ts:7 to :39 | yes: leap year 02/2028, 02/2026 and 12/2026; an amount not in the input, a date not in the input, a figure that is an input value | Met |
| R6 | agent-loop:194 to :209; accrual-entry.test.ts:115 | yes: re-run after a partial batch failure | Met |
| R7 | storyline:403 to :427; agent-loop:150 to :185, :227 to :295, :327 to :339; model-calls:211 to :230; step-failures:48 to :76; replay-adapter.test.ts:124, :134 | yes: 15 s per call (before and at), 30 s step budget (before and at), 8 iterations (no 9th) | Met |
| R8 | storyline:158 to :187 | n/a | Met |
| R9 | agent-loop:105, :395 to :415; step-failures:182 to :203; run-start:68 | yes: each call of a batch, user side, empty snapshot | Met |
| R13 | storyline:94 to :120, :213 to :236, :313 to :322; agent-loop:130, :185, :441; model-calls:148 to :174; run-state.test.ts:11 to :55 | n/a | Met |
| R1, R5 | storyline:98, :107 (end to end through F-04) | covered in F-04 | Met |
| R2, R3, R10, R11, R12 | no new behaviour in this item | n/a | n/a |

## Checks run

| Command | Result line |
|---|---|
| `npm run lint` | All nine steps `pass`; exit 0 |
| `npm test` | `Test Suites: 36 passed, 36 total` / `Tests: 691 passed, 691 total` |
| `npx jest test/policy test/adapters/model test/orchestrator test/workspace-service-trace.test.ts test/db test/ports` | `Test Suites: 24 passed, 24 total` / `Tests: 534 passed, 534 total` |
| `npm run lint:selftest` | `self-test passed` |
| `npx cds compile srv --to csn` | exit 0, no error output |
| `git diff main --stat -- tools/lint` | `tools/lint/standards.config.mjs \| 2 +-` (one line: `actionName` from F-04, `outcome` from F-05) |
| `git diff ef39020 --stat -- tools/lint` | `tools/lint/standards.config.mjs \| 2 +-` (`outcome` only) |
| `git diff ef39020 -- package.json` | `+ "zod": "^4.6.7"` only |
| `git grep -n -E "@sap-ai-sdk\|@langchain\|langchain" -- srv test package.json` | no output |
| `git grep -n -E "adapters/model\|ReplayModelAdapter\|replay" -- srv/agents srv/orchestrator` | srv/orchestrator/run-start.ts:10 and :11 only |
| `git grep -n -E "@sap/cds\|Date\.now\|new Date\(\|Math\.random\|process\.env\|console\." -- srv/policy srv/impact` | no output |
| `git grep -n "TraceEvents" -- srv` | governance-service.cds:7 (`@readonly`), orchestrator/trace-writer.ts:9, workspace-service.cds:13 (`@readonly`) |
| `git diff main -- srv test \| grep "^+.*(eslint-disable\|ts-ignore\|ts-expect-error\|ts-nocheck)"` | no output |
| `git log main..HEAD --format=%s` with `check-commit-msg.mjs` | 15 subjects, all exit 0 |
| `git branch --show-current` | `feature/20261205_03_orchestrator-and-replay` |

## Scope and architecture

- Files changed outside the plan: `test/helpers/agent-run.ts` replaces the planned `test/helpers/close-run.ts` for `startTestRun`, for the reason recorded in plan.md "Tests written". `test/ports/ports.test.ts` (F-03) was extended for the new port files (`model`, `posting`, `agent`) in the test commit. Every other file under `srv/` and `db/` is named in plan tasks 10 to 18.
- Behaviour no criterion asks for: none found.
- Tests changed to fit the implementation: none. `git log 364dfce..HEAD -- test` is empty. Every F-05 test file and the F-01 to F-04 test edits are in the test commit 364dfce.
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: none of substance. The run and step status come from `srv/policy/run-state.ts`, entries and posting dates from `srv/policy/accrual-entry.ts`, and the phrasing check from `srv/policy/number-check.ts`. The orchestrator stores what those functions return.
- Model boundary: the replay adapter and binder live in `srv/adapters/model/`. Agents and the orchestrator use `ModelPort` only (AC-10). No SDK dependency (AC-3).
- Non-negotiables: no SAP or Joule identity in the added files. No credentials. `.env`, `default-env.json` and `.cdsrc-private.json` are unchanged.

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|

None.

## Notes (not blocking)

- `main` does not contain F-04 yet, so `main..HEAD` diffs include F-04. The AC-1 wording ("one line changed, `'outcome'` added") holds as one line. Against `main`, that line also carries F-04's approved `'actionName'`. Against the F-04 tip it carries `'outcome'` only.
- AC-39 needs task 20 (STATUS row to `Done`). Nothing else is open.

## Verifier

Independent check by `spec-verifier` on 2026-12-05 at `2e93677` (implementation `1ce6144`, tests `364dfce`), branch `feature/20261205_03_orchestrator-and-replay`. Every criterion was checked again against the code and the test bodies, not taken from the table above. F-05-only diffs are taken against the F-04 tip `ef39020`.

Verdict: **PASS**. 38 of 39 criteria met. AC-39 is pending: the STATUS row is set to `Done` by the main session after this verdict. That is not a failure. No blocking finding.

### Gates run by the verifier

| Command | Result line |
|---|---|
| `npm test` | `Test Suites: 36 passed, 36 total` / `Tests: 691 passed, 691 total` (122.6 s) |
| `npm run lint` | all nine steps `pass` (es, format, types, cds, files, fiori, i18n, btp, ui5); `LINT_EXIT=0` |
| `git diff ef39020 --stat -- tools/lint` | `tools/lint/standards.config.mjs \| 2 +-`; the diff adds `'outcome'` to `enumElements` only (`'actionName'` on the same line is F-04) |
| `git diff ef39020 -- package.json` | `+ "zod": "^4.6.7"` only; the `[development]` auth block in `git diff main` is F-04 |
| `git grep -n -E "@sap-ai-sdk\|@langchain\|langchain" -- srv test package.json` | no output (exit 1) |
| `git grep -n -E "process\.env\|console\." -- srv` | no output |
| `git log --oneline 364dfce..HEAD -- test` | no output: no test changed after the test commit |
| `git log ef39020..HEAD --format=%s` | 8 subjects, all `type(scope): lower-case summary`, at most 72 characters (GIT-01). Branch name follows GIT-02. |

### Criteria spot-checked in code (beyond the test names above)

- AC-4, AC-33: srv/orchestrator/run-start.ts:120-123 refuses unless `SCRIPTED === 'true'` before anything is written. :52-97 writes run, five steps, `START_RUN` (`HUMAN`) and `RUNNING` in one transaction. :126-133 runs the steps after `setImmediate`, so the start returns before any step ends.
- AC-15 to AC-22: srv/orchestrator/agent-loop.ts:132-161. The order per call is validate (zod strict), permission (`denial`, skipped only for `IN_REQUEST`, where the F-04 `requestPosting` checks), execute, output validation, `TOOL_CALL SUCCEEDED`, then activity. Any failure returns at once (:210-214), so the rest of the batch is not run. :216 handles the iteration limit and :175-178 the step budget; neither writes a trace event.
- AC-19, AC-20: srv/orchestrator/model-calls.ts:87-103 times out with an `AbortController` and a timer race. agent-loop.ts:175 uses `min(15 s, remaining budget)`.
- AC-21, AC-22 (R4): srv/agents/accruals/request-posting.tool.ts:134 and build-accrual-entry.tool.ts:35 are `strictObject({ materialDocument })`, so an extra amount, account or date fails. build-accrual-entry.tool.ts:47-53 refuses a reference that no earlier tool result contained. Entries are built in srv/policy/accrual-entry.ts:324-338, with the posting date from `lastDayOfPeriod` (:307-321).
- AC-25 (R4, R13): srv/policy/number-check.ts:349-367. srv/orchestrator/model-calls.ts:134-153 sends the placeholder names only (:140-143).
- AC-12, AC-14: srv/adapters/model/replay.adapter.ts:295-301 looks up by `consumer/step/call` only. A miss rejects with `model.replayMiss`. There is no fallback.
- Decision 5: srv/policy/run-state.ts:332-346. It is re-evaluated after every step change (srv/orchestrator/step-runner.ts:198, :264) and after every decision (srv/orchestrator/proposal-lifecycle.ts, `refreshRunStatus` added after `applyKeyFigureEvent`).
- AC-38: test/workspace-service-trace.test.ts runs PATCH and DELETE under `describe.each` for both `WorkspaceService` and `GovernanceService`.

### Behavioural rules (TEST-03)

Tally of `(F-05 AC-n, ...)` test names: R4 29, R6 5, R7 43, R8 5, R9 18, R13 27. Each rule's test asserts its boundary:

- R4: no amount, account or date in the stored file; strict input; unknown reference; leap year 02/2028.
- R6: re-run after a partial batch, no second document.
- R7: 15 s per call, 30 s per step, 8 iterations with no 9th call, replay miss, port failure in the middle of a batch.
- R8: no snapshot, e-mail, run ID, UUID or time stamp in any prompt.
- R9: 8 checks for a batch of 8, user side with 1710 only, empty snapshot.
- R13: counts from tool results, phrasing check.

### Architecture and standards

- `srv/policy/run-state.ts`, `accrual-entry.ts` and `number-check.ts` import only `../ports/ledger.port` (type) and `./posting-rules` (type). They use no CAP, no clock, no random numbers and no environment.
- `srv/ports/*.port.ts` hold types and interfaces only. `ModelCallFailure` is a shape, and the error classes live in the orchestrator and the adapter. `test/ports/ports.test.ts` checks this.
- Agents import ports, policy, `zod` and their own tools. Neither agents nor adapters import `srv/orchestrator/`; the only mention of the orchestrator in `srv/ports/` is in comments.
- No AI SDK anywhere. The model is reached through `ModelPort`. The only orchestrator import from `srv/adapters/model/` is the binder in run-start.ts:10-11, as planned.
- No amount, account, document number or date is taken from model output. Model input is limited to `{}` or a `materialDocument` reference. The model view of tools carries references and texts, never amounts.
- Every tool call is traced as `TOOL_CALL` with an outcome. Denials are traced as `PERMISSION_DENIED`. `COMPLETE_STEP` is written per finished step.
- All new texts are i18n keys with `#XMSG`, `#YMSG`, `#XTIT` or `#XFLD` comments (`lint:i18n` passes).
- Non-negotiables: no SAP or Joule identity in the added code, texts or data. Synthetic data only. No credential files.

### Notes (not blocking)

1. AC-22 test names carry R4 only, although the spec's rule table also lists AC-22 under R7. TEST-03 is still met, because R7 has 43 named tests.
2. The text `model.replayMiss` (srv/_i18n/i18n.properties) ends with "or run in live mode". Until F-10, live mode refuses to start (decision 9), so the advice cannot be followed yet. Consider rewording it in F-10.
3. `activity.toolFailed` puts the raw error message into `{1}` (srv/orchestrator/agent-loop.ts:110, step-runner.ts:235). The figure check of AC-34 is asserted on the storyline run only, so a port error message could bring a figure or technical wording into a FAILED entry. The criteria do not ask for more.
4. Jest prints "A worker process has failed to exit gracefully". The run still passes; this is probably a timer left by the fake-timer suites.
5. The verifier did not run the plan's open point that `cds build` must copy `srv/adapters/model/storyline-responses.json`, because a local hook blocked the scratch build. It stays open for F-08.
6. architecture-spec.md v0.5 (commit 88a3ad2) records F-05 decisions 2 to 4, which are documented as answers of the user in spec.md "Decisions". It is a separate docs commit, not part of the implementation.
