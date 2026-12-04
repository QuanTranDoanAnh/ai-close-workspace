---
id: F-04
verdict: FAIL
verified-against: feature/20261205_01_policy-and-proposal-lifecycle @ 0dc5d39
date: 2026-12-05
---

# Verification of F-04

Verified independently by `spec-verifier`. One blocking finding (AC-7 grep). AC-36 is open by design: the plan sets the STATUS row to `Done` in task 16, after verification.

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | Met | `npm run lint`: all nine steps `pass` (es, format, types, cds, files, fiori, i18n, btp, ui5), exit 0. `git diff main -- srv test \| grep -E "eslint-disable\|ts-ignore\|ts-expect-error\|ts-nocheck"` prints nothing. `git diff main --stat -- tools/lint` prints `tools/lint/standards.config.mjs \| 2 +-`. The only change adds `'actionName'` to `enumElements`, which the user approved in open question 12 (own commit `chore(lint): check actionName as an enum element`). `npm run lint:selftest`: `self-test passed`. |
| AC-2 | Met | `npm test`: `Test Suites: 26 passed, 26 total`, `Tests: 440 passed, 440 total`. Every F-04 test name carries `(F-04 AC-n ...)`. The rule IDs of the "Rules that apply" table appear in the names (see Behavioural rules). The F-02 tests were updated in the test commit as plan task 6 and decision 7 require. |
| AC-3 | Met | `git grep -n -E "@sap/cds\|@sap-ai-sdk\|langchain\|Date\.now\|new Date\(\|Math\.random\|process\.env\|console\." -- srv/policy srv/impact` prints nothing. `npm run lint` step `es` passes, which includes the SRV-10 boundaries. `srv/policy/*` and `srv/impact/*` import only `../ports/ledger.port` types and each other. |
| AC-4 | Met | `gives identical results field by field when the 48,200.00 decision is evaluated twice (F-04 AC-4, R1)` (test/policy/posting-rules.test.ts:181); `gives identical results when the 48,200.00 effect is computed twice (F-04 AC-4, R13)` (test/impact/impact-calculator.test.ts:97); `... anomaly is computed twice (F-04 AC-4, R13)` (:146). |
| AC-5 | Met | test/orchestrator/posting-requests.test.ts:70 `posts automatically as document 0100000001 (F-04 AC-5, R1)`; :74 `writes two journal lines with poster AGENT_ACCR_01`; :79 `creates no proposal`; pure boundary test test/policy/posting-rules.test.ts:68 `posts 25,000.00 EUR automatically, at the limit`. |
| AC-6 | Met | posting-requests.test.ts:98 `holds the entry for approval`, :102 `creates one PENDING proposal with reason code OVER_LIMIT (F-04 AC-6, R1, R5)`, :107 `names R1, the amount 25,000.01 and the limit 25,000.00 in the reason text`, :114 `writes no journal line`. Text: srv/_i18n/i18n.properties:38. |
| AC-7 | **Not met** | Behaviour met: posting-requests.test.ts:130 `posts receipt 4500001008 of 48,200.00 EUR automatically when AUTO_POST_LIMIT is 50000.00 (F-04 AC-7, R1)`. The limit is read from `Settings` at srv/orchestrator/posting-requests.ts:204. Command not met: `git grep -n -E "25000\|25,000" -- srv` prints `srv/policy/amounts.ts:41:/** Formats cents for texts with fixed en grouping: 2500001 gives '25,000.01'. */`. The criterion requires the grep to print nothing. The match is a doc-comment example, not a limit literal. |
| AC-8 | Met | posting-requests.test.ts:157 `refuses 4,800.00 EUR with a cause naming AUTO_POST_LIMIT when the setting is %s (F-04 AC-8, R1)`, with the cases missing, empty, `abc` and `-5.00`. Each asserts status 400, a message containing `AUTO_POST_LIMIT` and an unchanged state. posting-requests.test.ts:171 `refuses a 4,800.00 entry in USD with a cause naming the currency (F-04 AC-8)`. The rendered text is `Currency {0} is not supported...` (srv/_i18n/i18n.properties:17), so it names `USD`. Pure tests: test/policy/posting-rules.test.ts:44 and :129. |
| AC-9 | Met | posting-requests.test.ts:202 `holds it with reason code SECOND_COMPANY_CODE (F-04 AC-9, R2, R5)`, :207 `names R2 in the reason text`, :211 `posts nothing although 3,150.00 is below the limit`. |
| AC-10 | Met | posting-requests.test.ts:223 `creates exactly one proposal with reason code SECOND_COMPANY_CODE (F-04 AC-10, R1, R2)`, :228 `names both R1 and R2 in the reason text`. Code: srv/policy/posting-rules.ts:57-59. |
| AC-11 | Met | test/orchestrator/clearing-requests.test.ts:48 `clears automatically with clearing document 1400000001`, :52 `clears open item 9000000931 and leaves 9000001032 of 2,210.00 open`, :56 `writes one CLEARED event by AGENT_AR_01 as AGENT with reference 1400000001`. |
| AC-12 | Met | clearing-requests.test.ts:113 `holds the clearing as one proposal with reason code NO_UNIQUE_MATCH (F-04 AC-12, R10, R5)`, :119 `names R10`, :123 `leaves both 6,480.00 items of DC03 open`, :127 `issues no clearing document`. Candidates are read at decision time: srv/orchestrator/posting-requests.ts:319-324. |
| AC-13 | Met | clearing-requests.test.ts:148 `holds the clearing with reason code NO_UNIQUE_MATCH (F-04 AC-13, R10, R5)`, :153 `clears nothing`. |
| AC-14 | Met | test/policy/permission-check.test.ts:58, :68, :84, :100, :110: the five cases give allowed; denied on the AGENT side; denied on the AGENT side; allowed; denied on the USER side. The texts name R9 and the side: srv/_i18n/i18n.properties `permission.deniedAgent` and `permission.deniedUser`. |
| AC-15 | Met | permission-check.test.ts:162 `denies every agent and every action on the user side for the snapshot %p (F-04 AC-15, R9)`. posting-requests.test.ts:251 `denies the 4,800.00 EUR posting`, :255 `does not pass the posting to the ledger`, :259 `creates no proposal`, :263 `writes exactly one PERMISSION_DENIED event by AGENT_ACCR_01 as AGENT`. |
| AC-16 | Met | posting-requests.test.ts:301 to :365: documents `0100000001` to `0100000007`; 14 lines with poster `AGENT_ACCR_01`; one proposal `PENDING` `OVER_LIMIT`; anomaly with average 16,100.00; effect -48,200.00 and blockers -1; a non-empty key; the lines; sources `4500001008` and `5000002008`; `postingsAuto` = 7; 7 `POSTED` and 1 `APPROVAL_REQUESTED` events by `AGENT_ACCR_01`/`AGENT`. |
| AC-17 | Met | posting-requests.test.ts:392 `marks every outcome as a repeat (F-04 AC-17, R6)`, :396, and :408 `writes no journal line, no proposal and no trace event, and postingsAuto stays 7`. |
| AC-18 | Met | test/orchestrator/proposal-lifecycle.test.ts:78 `refuses %s as decider with 403 and keeps the proposal PENDING (F-04 AC-18, R3)` for `AGENT_ACCR_01` and `AGENT_ICO_01`. Code: srv/policy/decision-rules.ts:29-31. |
| AC-19 | Met | test/workspace-service-decisions.test.ts:36 `answers approve without credentials with 401 ... (F-04 AC-19, R3)`; :41 `answers %s by a user with role Viewer only with 403 and keeps the proposal PENDING`. Model: srv/workspace-service.cds:16-19 (`@(requires: 'Controller')`). |
| AC-20 | Met | proposal-lifecycle.test.ts:99, :103 (status `POSTED`, `0100000008`, decided by `controller` at `NOW`), :113 (poster `AGENT_ACCR_01`), :118 (`APPROVED` by HUMAN, then `POSTED` by AGENT with reference `0100000008`), :127 `counts postingsApproved = 1 and raises changeCounter`. |
| AC-21 | Met | proposal-lifecycle.test.ts:133 `returns the proposal unchanged when approve is called again (F-04 AC-21, R6)`. Concurrent pair (`Promise.allSettled` of two `approveProposal`): :201 `yields exactly one journal document`, :213 `writes one APPROVED and one POSTED event`, :218 `raises postingsApproved by exactly one`. |
| AC-22 | Met | posting-requests.test.ts:441 `fails the request of 4,800.00 EUR with a plain-language cause (F-04 AC-22, R7)`, :447, :452, :456 `posts exactly one document when the request is repeated after the port recovers (F-04 AC-22, R6, R7)`. |
| AC-23 | Met | proposal-lifecycle.test.ts:240, :246 `leaves the proposal APPROVED without a document number (F-04 AC-23, R7; open question 4)`, :251, :257, :261 `posts exactly one document on the second approve, with no second APPROVED event (F-04 AC-23, R6, R7)`. |
| AC-24 | Met | proposal-lifecycle.test.ts:284, :289, :293 (`REJECTED`, decider and time, no journal line, `REJECTED` event by HUMAN). |
| AC-25 | Met | proposal-lifecycle.test.ts:360 `refuses %s on the %s proposal with 409 and changes nothing (F-04 AC-25)`; :377 `answers %s on an unknown proposal ID with 404 and changes nothing`; :366 NO_UNIQUE_MATCH (open question 13). Pure: test/policy/decision-rules.test.ts:107. |
| AC-26 | Met | proposal-lifecycle.test.ts:156, :161, :167 (`REVERSED` with reference `0100000008`), :174 (`postingsApproved` back to 0), :178 `posts a new document 0100000009 on the next approve`. |
| AC-27 | Met | proposal-lifecycle.test.ts:303, :307, :312 `posts exactly one document on a later approve (F-04 AC-27, R6)`. |
| AC-28 | Met | test/impact/impact-calculator.test.ts:103 (32,200.00 not flagged), :107 (32,200.01 flagged), :111 (48,200.00 flagged, average 16100.00), :115 (the other seven not flagged), :122 (`DS01` 24733.33). |
| AC-29 | Met | impact-calculator.test.ts:137 `does not flag and gives no reference average with only two monthly amounts (F-04 AC-29, R13)`. |
| AC-30 | Met | impact-calculator.test.ts:71 `gives 0.00 for an entry with only balance-sheet lines 21900000 and 12100000 (F-04 AC-30, R13)`. |
| AC-31 | Met | test/orchestrator/close-run-check.test.ts:106 `counts postingsAuto = 9`, :110 `counts postingsApproved = 2`, :114 `creates exactly 10 journal documents`, :119 `creates exactly 1 clearing document, 1400000001`, :126 `keeps amount, account, company code, currency and date of every request unchanged in the journal (F-04 AC-31, R4)`. |
| AC-32 | Met | close-run-check.test.ts:141, :150, :158 (reference on every `POSTED`/`CLEARED`), :167 (agent actions under a technical user, `AGENT`), :178 (human decisions `HUMAN`). |
| AC-33 | Met | `git grep -n "TraceEvents" -- srv` prints only srv/governance-service.cds:7 and srv/workspace-service.cds:13 (both `@readonly`), plus srv/orchestrator/trace-writer.ts:9. The trace writer contains only `INSERT` (:37-49) and a `SELECT` (:59-63). HTTP test: test/workspace-service-decisions.test.ts:84 `answers %s on TraceEvents of the %s service with 4xx and leaves the event unchanged (F-04 AC-33)` covers PATCH and DELETE on both services. |
| AC-34 | Met | `carry a reason code and a reason text naming R1, R2 or R10 in line with the code (F-04 AC-34, R5)` in clearing-requests.test.ts:160, posting-requests.test.ts:465, proposal-lifecycle.test.ts:385, close-run-check.test.ts:186 and workspace-service-decisions.test.ts:73. |
| AC-35 | Met | `git grep -n -i -E "ModelPort\|@sap-ai-sdk" -- srv` prints nothing. |
| AC-36 | Open (plan task 16) | `git log main..HEAD --format=%s`: seven subjects, each accepted by `node tools/lint/check-commit-msg.mjs` (exit 0). Branch `feature/20261205_01_policy-and-proposal-lifecycle` follows GIT-02. The F-04 row of docs/work/STATUS.md:16 shows `In progress`, not `Done`. The plan sets it in task 16, after verification passes. The table format is unchanged. |

Criteria met: 34 of 36. AC-7 is not met (blocking). AC-36 is pending task 16.

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R1 | posting-rules.test.ts:68 `posts 25,000.00 EUR automatically, at the limit (F-04 AC-5, R1)`; :72 `holds 25,000.01 EUR ... just above the limit (F-04 AC-6, R1)` | yes: at the limit and one cent above | Met |
| R2 | posting-rules.test.ts:139 `holds a 3,150.00 EUR intercompany correction ... below the limit (F-04 AC-9, R2)`; :161 `posts 3,150.00 EUR automatically when the lines touch only 1010` | yes: one company code against two | Met |
| R3 | decision-rules.test.ts:23, :51, :64; proposal-lifecycle.test.ts:78; workspace-service-decisions.test.ts:36, :41 | yes: technical user with role Controller, Viewer, unauthenticated, controller lacking a company code | Met |
| R4 | close-run-check.test.ts:126, :136 (F-04 AC-31, R4); posting-requests.test.ts:343 | n/a | Met |
| R5 | posting-requests.test.ts:107; AC-34 tests in five files | n/a | Met |
| R6 | posting-requests.test.ts:392 to :408; proposal-lifecycle.test.ts:133, :201 to :218, :261 | yes: sequential repeat and concurrent pair | Met |
| R7 | posting-requests.test.ts:441 to :456; proposal-lifecycle.test.ts:240 to :261 | yes: failure, then recovery | Met |
| R9 | permission-check.test.ts:58 to :162; posting-requests.test.ts:251 to :263 | yes: each side, and an empty or unreadable snapshot | Met |
| R10 | clearing-rules.test.ts:61 to :112; clearing-requests.test.ts:48 to :153 | yes: zero, one and two candidates; 6,480.01 | Met |
| R13 | impact-calculator.test.ts:103 `does not flag 32,200.00 ... exactly twice the mean`, :107 one cent above; key-figures.test.ts:11 | yes: exactly twice the mean and one cent above | Met |
| R8, R11, R12 | no behaviour in this item | n/a | n/a |

## Checks run

| Command | Result line |
|---|---|
| `npm run lint` | All nine steps `pass`; exit 0 |
| `npm test` | `Test Suites: 26 passed, 26 total` / `Tests: 440 passed, 440 total` |
| `npx jest test/policy test/impact test/orchestrator test/workspace-service-decisions.test.ts test/db test/demo-admin-service.test.ts` | `Test Suites: 17 passed, 17 total` / `Tests: 332 passed, 332 total` |
| `npm run lint:selftest` | `self-test passed`, exit 0 |
| `npx cds compile srv --to csn` | exit 0, no error output |
| `git diff main --stat -- tools/lint` | `tools/lint/standards.config.mjs \| 2 +-` (approved, open question 12) |
| AC-3 grep | no output |
| `git grep -n -E "25000\|25,000" -- srv` | `srv/policy/amounts.ts:41:/** Formats cents for texts with fixed en grouping: 2500001 gives '25,000.01'. */` |
| `git grep -n "TraceEvents" -- srv` | governance-service.cds:7 (`@readonly`), orchestrator/trace-writer.ts:9, workspace-service.cds:13 (`@readonly`) |
| `git grep -n -i -E "ModelPort\|@sap-ai-sdk" -- srv` | no output |
| `git log main..HEAD --format=%s` with `check-commit-msg.mjs` | 7 subjects, all exit 0 |

## Scope and architecture

- Files changed outside the plan: `srv/orchestrator/records.ts` holds the shared reads and the `inTransaction` helper used by the planned orchestrator modules. `test/fixtures/seed-files.ts` is a test fixture. Both are supporting files in planned folders; neither adds behaviour of its own.
- Behaviour no criterion asks for: an unknown run or agent is refused with 404 (`run.notFound`, `agent.notFound`, srv/orchestrator/records.ts:92 and :101). The i18n key `source.bankLine` describes a held clearing's source. All three are small and consistent with the spec.
- Tests changed to fit the implementation: none. `git log main..HEAD --stat -- test/` shows every test file only in the test commit `test(policy): add failing tests for the f-04 policy core`. The F-02 test edits are plan task 6 (decision 7).
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: none of substance. The orchestrator sums debits (`debitTotal`, posting-requests.ts:215) with `toCents`/`fromCents` from `srv/policy/amounts.ts` to store the proposal amount. It counts rows for blockers and passes the counts to `countBlockers` (run-figures.ts:252-262). The decisions themselves come from `decidePosting`, `decideClearing`, `checkPermission`, `checkDecider`, `checkTransition`, `anomaly`, `effectOnResult` and `nextKeyFigures`.
- Model: no reference to `ModelPort` or an SDK in srv/ (AC-35). Amounts, accounts, dates and references pass from request to port unchanged (posting-requests.ts:276-285; proposal-lifecycle.ts:127-136).
- Non-negotiables: no SAP or Joule identity in the added lines. The mocked users in package.json have empty passwords (local development profile only). No `.env`, `default-env.json` or `.cdsrc-private.json` is changed.

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|
| 1 | AC-7 requires `git grep -n -E "25000\|25,000" -- srv` to print nothing. It prints the doc-comment example `'25,000.01'`. This is not a limit literal, but the criterion's command fails as written. Changing the example in the comment (for example to `2500001 gives '25,000.01'` → `1234501 gives '12,345.01'`) clears it. | srv/policy/amounts.ts:41 | backend-developer |

## Notes (not blocking)

- Implementer point 1: `parseAutoPostLimit` accepts `0.00` (srv/policy/posting-rules.ts:66, `NON_NEGATIVE_AMOUNT`), which holds every posting. AC-8 and open question 11 name only missing, empty, `abc` and negative as invalid, so `0.00` is not required to be refused. The refusal text asks for "a positive amount" (srv/_i18n/i18n.properties:56), which does not match the accepted range. Align the wording ("zero or more") or refuse zero; either is consistent with the spec.
- Implementer point 2: a successful approval raises `changeCounter` by 2 (`STATE_CHANGED` for APPROVED at proposal-lifecycle.ts:158, then `APPROVED_POSTED` at :176). AC-20 requires only "higher than before". This is met.
- Implementer point 3: a held clearing gets `effectOnResult` 0.00, no anomaly and no lines (posting-requests.ts:327-336). No criterion covers it. It is consistent with open question 7 (no P&L lines) and open question 9 (anomaly is a supplier history concept).
- Implementer point 4: `records.ts` and the keys `run.notFound`, `agent.notFound` and `source.bankLine` were added beyond the plan. They are supporting code with texts, and lint i18n passes. See Scope.
- Implementer point 5: `decideClearing` does not compare currency (srv/policy/clearing-rules.ts:30-45). R10 and AC-11 to AC-13 define the match on business partner and amount only, so this is not a violation. A non-EUR bank line is not refused, unlike postings (AC-8 covers postings only).
- Implementer point 6: the AC-8 USD test accepts a message matching `/USD|EUR/` (posting-requests.test.ts:182), which is weaker than "naming the currency". The rendered text `Currency USD is not supported. Post the entry in EUR.` (srv/_i18n/i18n.properties:17) does name it, so the criterion is met. Tightening the assertion to `USD` would make the test prove it.
- In `approveProposal`, a caller that loses the PENDING to APPROVED race still calls the port (proposal-lifecycle.ts:152-161). One document results only because the port is idempotent on the stored key, which the concurrent test proves (AC-21).
- AC-36: set the F-04 row to `Done` (task 16) once finding 1 is resolved.
