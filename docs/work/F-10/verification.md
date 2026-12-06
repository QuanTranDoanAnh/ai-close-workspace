---
id: F-10
verdict: FAIL
verified-against: feature/20261206_01_genai-hub-adapter, working tree (uncommitted) against main at 102839e
date: 2026-12-06
---

# Verification of F-10

Interim pass (plan task 12) before the user's live runs (task 10) and the T3 write-up (task 11). The verdict is FAIL only because AC-2 (5 failing tests), AC-17, AC-20 (tokens > 0), AC-25, AC-26 and AC-27 cannot be met until tasks 10 and 11 are done and the work is committed. No blocking finding was found in the code delivered so far. Re-run this verification after task 11.

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | Met | `npm run lint`: exit 0, summary `pass` for es, format, types, cds, files, fiori, i18n, btp, ui5. `git diff main --stat -- tools/lint` prints nothing. No `eslint-disable`, `@ts-ignore`, `@ts-expect-error` or `prettier-ignore` added (grep over `git diff main` and the untracked files prints nothing). |
| AC-2 | Open: waits for task 10 | `npm test`: `Test Suites: 2 failed, 42 passed, 44 total`; `Tests: 5 failed, 1010 passed, 1015 total`. The 5 failures are exactly the expected ones: the four `(F-10 AC-17)` tests in `test/adapters/model/replay-adapter.test.ts` and `counts input and output tokens greater than 0 for CLOSING_ADVISOR and ACCRUALS (F-10 AC-20)` in `test/orchestrator/storyline-run.test.ts`. They need the recorded stored responses. F-05 test changes match the amended AC-2: F-05 AC-33 drops `false` and asserts "true or false" (`test/orchestrator/run-start.test.ts`), the F-05 AC-32 "tokens 0" test was replaced (`storyline-run.test.ts`), and the F-05 AC-23/AC-24 scans read only `selection`/`phrasing` (`replay-adapter.test.ts`). Every new test carries `(F-10 AC-n)`. |
| AC-3 | Met | `git diff main -- package.json`: the only added dependency is `"@sap-ai-sdk/orchestration": "^2.19.1"`. `package-lock.json` is changed (it must be committed with the work). The SDK is imported only in `srv/adapters/model/orchestration.adapter.ts:10-11`. Note: `git grep` sees only tracked files, so the check was run with ripgrep over `srv/` and `test/`. The only other hit is a comment at `test/helpers/hub-stand-in.ts:12`. |
| AC-4 | Met (one expected exception) | Credential grep: one hit, `tools/lint/check-btp.mjs:115` (the lint kit's own detector, which may not be edited). This exception was agreed with the user on 2026-12-06. A ripgrep over the untracked files under `srv/` and `test/` gives no hit. `git grep -n "process.env" -- srv` prints nothing, and ripgrep over the untracked `srv/` files gives no hit either. `.gitignore` lists `default-env.json`, `.env` and `.cdsrc-private.json`. |
| AC-5 | Met | `test/orchestrator/live-run.test.ts`: `ends step 1 DONE, step 2 NEEDS_DECISION ... (F-10 AC-5)`, `posts documents 0100000001 to 0100000007, all by AGENT_ACCR_01 (F-10 AC-5, R1, R9)`, `holds one PENDING proposal of 48,200.00 EUR ... (F-10 AC-5, R1, R13)`, `counts postingsAuto 7 and blockersNow 6 ... (F-10 AC-5, R13)`, `reaches the hub and never calls the replay adapter (F-10 AC-5)`: all pass. |
| AC-6 | Met | `live-run.test.ts` lines 90-131: deployment endpoint, model and temperature 0, input and output filtering `(F-10 AC-6, R8)`, the accruals and closing advisor tool names, no placeholder values `(F-10 AC-6, R4)`. `orchestration-adapter.test.ts` checks the JSON schema as parameters with `strict` and a phrasing request without values: all pass. Implementation: `srv/adapters/model/orchestration.adapter.ts:77-88, 233-245`. |
| AC-7 | Met | `live-run.test.ts:133` `counts per consumer one call per reply with 1,200 input and 85 output tokens each (F-10 AC-7)` and `:149` `counts 4 ACCRUALS calls with 4,800 input and 340 output tokens ... (F-10 AC-7)`: pass. |
| AC-8 | Met | `test/orchestrator/live-failures.test.ts:99-135`, 9 tests `(F-10 AC-8, R7)`: step 2 FAILED, activity entry, nothing posted, no trace event, exactly one request (no retry), no replay fallback, failed call not counted, step 1 DONE, run FAILED. All pass. |
| AC-9 | Met | `live-failures.test.ts:170-192` `(F-10 AC-9, R7)`: IN_PROGRESS at 14 s, FAILED after 15 s, timeout entry, no trace event, not counted, one request. All pass. |
| AC-10 | Met | `live-failures.test.ts:208-227` `(F-10 AC-10, R7)`: output filter gives FAILED, filter entry, no further request, nothing posted, not counted. The adapter tests cover the input filter too. Implementation: `orchestration.adapter.ts:135-138, 165-167`. |
| AC-11 | Met | `live-failures.test.ts:243-261` `(F-10 AC-11, R7)`: FAILED, `model.answerInvalid` entry, no TOOL_CALL event, nothing posted, not counted. Implementation: `orchestration.adapter.ts:173-181`. |
| AC-12 | Met | `live-failures.test.ts:289-298` `(F-10 AC-12, R4, R7)`, three cases (amount, `51000000`, 2026-10-31): one TOOL_CALL FAILED, step 2 FAILED, no journal line or proposal. All pass. |
| AC-13 | Met | `test/adapters/model/orchestration-adapter.test.ts:355` `fills the placeholders ... (F-10 AC-13, R4, R13)`, `:359` `rejects a reply with the figure 48,300.00 ... (F-10 AC-13, R13)`, `:363` `sends neither 48,200.00 nor 25,000.00 to the hub (F-10 AC-13, R4)`: pass. |
| AC-14 | Met | `live-run.test.ts:154-191`, 5 tests `(F-10 AC-14, R8)`: no snapshot, no e-mail, no run ID/UUID/idempotency key, no `2026-10-31T`, only seed owner names and no technical user. The extra fixed user message of the adapter (`orchestration.adapter.ts:35-37`) is in the serialised requests these tests scan, and they pass. |
| AC-15 | Met | `test/orchestrator/run-start.test.ts`, three configurations: `refuses the start with status 400 (F-10 AC-15)`, `says in plain language that the generative AI hub is not configured (F-10 AC-15)`, `names the missing configuration %s (F-10 AC-15)`, `creates no run, no plan step and no trace event (F-10 AC-15)`. All pass. Implementation: `srv/orchestrator/run-start.ts` `parseScripted`/`modelPortOf`, `srv/orchestrator/hub-config.ts`. |
| AC-16 | Met | `run-start.test.ts`: `never constructs or calls the live adapter (F-10 AC-16, AD-07)`, `answers every model call from the replay adapter (F-10 AC-16, AD-07)`, `reaches the storyline outcome ... (F-10 AC-16, R1)`: pass. `srv/adapters/model/index.ts` `bindModelPort` returns `replay` before it touches `live`. |
| AC-17 | Open: waits for task 10 | `git grep -n "Hand-written for F-05" -- . ":!docs"` prints 6 hits in `srv/adapters/model/storyline-responses.json` (lines 6, 21, 30, 45, 104, 163). The four `(F-10 AC-17)` tests fail as expected. The schema for the recorded form is in place (`srv/adapters/model/replay.adapter.ts`, `recordedSchema`). |
| AC-18 | Met on the current content; re-check after task 10 | `replay-adapter.test.ts:176` `contains no date in the model content (F-05 AC-23, F-10 AC-18, R4)`, `:195` `refers in tool inputs only to material documents 5000002001 to 5000002008 ... (F-10 AC-18, R4)` and the amount/account/company code scans: pass on the present placeholder content. They must pass again on the recorded content. |
| AC-19 | Met (on the present stored responses; re-check after task 10) | `storyline-run.test.ts:235, 241, 246, 354` `(F-10 AC-19, R1)`: 4500001001 at 25,000.00 posted without approval, 48,200.00 held, under 15 s, after approval 0100000008 with 8 postings and 7 automatic. All pass. |
| AC-20 | Partly met; open: waits for task 10 | Pass: `keeps one usage row per consumer with one call per stored response consumed and the sums of their stored tokens (F-05 AC-32, F-10 AC-20)` and the replay adapter tests (stored tokens returned, also with a differing prompt hash, Q10). Fail as expected: `counts input and output tokens greater than 0 ... (F-10 AC-20)`, because the placeholders carry no tokens. |
| AC-21 | Met | `storyline-run.test.ts:473` `adds neither a call nor tokens for the missing response ... (F-10 AC-21, R7)` passes. The F-05 AC-14 tests (FAILED entry naming the missing response, no other adapter, no posting) still pass. |
| AC-22 | Met | `test/orchestrator/storyline-recording.test.ts` (failing accruals: temp file byte-identical, report has deviations) and `test/orchestrator/storyline-outcome.test.ts` (one deviation per changed value): all `(F-10 AC-22)` tests pass. Implementation: `srv/orchestrator/storyline-recording.ts:237-241`. |
| AC-23 | Met | `storyline-recording.test.ts` `(F-10 AC-23)`: entries for exactly the calls made, stand-in tokens 1,200/85, prompt hash equal to the logged hash, recording marker, other agents' entries kept, and the replay of the written file gives the storyline outcome. All pass. |
| AC-24 | Met | `live-run.test.ts:193, 197, 211` `(F-10 AC-24)`: one hash entry per live call; consumer, step and call named; no task text, schema, credential or token in the log. All pass. |
| AC-25 | Open: waits for task 10/11 | The user's live recording run has not been done. The command, its output and the elapsed time go here after task 10. |
| AC-26 | Open: waits for task 10/11 | `docs/work/F-10/t3-spike.md` does not exist yet. Only the procedure is tested: `storyline-recording.test.ts:135, 227, 232` `(F-10 AC-26)` pass. |
| AC-27 | Open: waits for commit and closure | `git log main..HEAD --format=%s` gives `docs(docs): specify and plan F-10` (GIT-01 form). Branch `feature/20261206_01_genai-hub-adapter` follows GIT-02. The F-10 row in `docs/work/STATUS.md` is `In progress`, as instructed for this interim pass, and the table format is unchanged. The implementation is not committed yet. |

Summary: 19 met (AC-18 and AC-19 to be re-checked on the recorded content), 1 partly met (AC-20), 6 open (AC-2, AC-17, AC-25, AC-26, AC-27, and the AC-20 remainder). 27 criteria in total.

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R1 | `posts receipt 4500001001 at 25,000.00 EUR without approval, at the limit (F-10 AC-19, R1)`; `holds 48,200.00 EUR above the limit ... (F-10 AC-19, R1)` | Yes: 25,000.00 at the limit is posted; 48,200.00 is held | Met |
| R4 | `live-failures.test.ts` AC-12 cases `(F-10 AC-12, R4, R7)`; `sends neither 48,200.00 nor 25,000.00 to the hub (F-10 AC-13, R4)`; AC-18 content scans | Amount, account and date each added to `requestPosting` and each rejected; phrasing gets names only | Met |
| R7 | AC-8 to AC-11 tests `(…, R7)`; `(F-10 AC-21, R7)` | HTTP 500, timeout at 15 s (14 s still running), output and input filter, malformed JSON, replay miss; no retry and no fallback | Met |
| R8 | `(F-10 AC-14, R8)` five tests; `switches input and output filtering on in every request (F-10 AC-6, R8)` | Snapshot, e-mail, UUID/run ID/idempotency key, timestamp, person names | Met |
| R13 | `rejects a reply with the figure 48,300.00 that is not in the input data (F-10 AC-13, R13)`; `(F-10 AC-5, R13)` | 48,300.00 against inputs 48,200.00/25,000.00 | Met |
| R6 | The F-05 AC-17 tests in `storyline-run.test.ts` (re-run without duplicate documents) | Unchanged; pass | Met |

## Checks run

| Command | Result line |
|---|---|
| `npm run lint` | exit 0; all nine steps `pass` |
| `npm test` | `Test Suites: 2 failed, 42 passed, 44 total`; `Tests: 5 failed, 1010 passed, 1015 total` (the 5 expected AC-17/AC-20 failures) |
| `git diff main --stat -- tools/lint` | (empty) |
| `git diff main -- package.json` | adds `@sap-ai-sdk/orchestration ^2.19.1`, `record:storyline`, the `generativeAiHub` requires entry, the jest ts-jest transform for `.m?js` and `transformIgnorePatterns` |
| `git grep -n "@sap-ai-sdk" -- srv test` | (empty: the adapter is untracked). Ripgrep: `srv/adapters/model/orchestration.adapter.ts:10,11`, `test/helpers/hub-stand-in.ts:12` (comment) |
| `git grep -n -i -E "clientsecret\|client_secret\|serviceurls\|AICORE_SERVICE_KEY" -- . ":!docs"` | `tools/lint/check-btp.mjs:115` only (expected exception) |
| `git grep -n "process.env" -- srv` | (empty) |
| `git grep -n "Hand-written for F-05" -- . ":!docs"` | 6 hits in `srv/adapters/model/storyline-responses.json` (expected until task 10) |
| `git log main..HEAD --format=%s` | `docs(docs): specify and plan F-10` |

## Scope and architecture

- Files changed outside the plan: `test/db/seed-data.test.ts:306` (the F-02 AC-22 regex `clientsecret` becomes `client.?secret`). The change makes the test stricter, not weaker, and keeps the literal out of the AC-4 grep. `tsconfig.jest.json` and the jest settings in `package.json` were chosen by the user.
- Behaviour no criterion asks for: none found. The two departures from the plan were judged as follows:
  - `ModelAdapters.live` accepts a ready port as well as a factory (`srv/adapters/model/index.ts`). AC-16 still holds because `bindModelPort` returns `replay` without reading `live` when scripted, and the AC-16 test passes.
  - The fixed extra user message (`orchestration.adapter.ts:35-37`) carries no data and is included in every serialised request that the R8/AC-14 tests scan. AC-6 tests pass on the same requests.
- Tests changed to fit the implementation: none beyond the AC-2 amendments. The F-05 AC-33, AC-32, AC-23 and AC-24 changes are the ones AC-2 permits.
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: the storyline outcome check sits in `srv/orchestrator/storyline-outcome.ts`, as the user decided (plan decision 5). It is a test harness for recordings, not a business decision. The SDK is imported only in `srv/adapters/model/`. The orchestrator reaches the model only through `ModelPort`. No amount, account, document number or date is taken from model output: tool inputs pass the existing schema validation (AC-12), and phrasing passes the number check (AC-13).
- Non-negotiables: no SAP or Joule product identity found in the new code or texts (the SDK and service are named only as dependencies). No credentials and no real data.

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|
| – | None in the delivered code. The open criteria (AC-2, AC-17, AC-20 remainder, AC-25, AC-26, AC-27) wait for tasks 10 and 11 and the commit. | – | user (task 10), backend-developer (task 11), main session (commit, STATUS) |

## Notes (not blocking)

- `test/orchestrator/run-start.test.ts` (AC-16 block): the comment "the cast keeps the F-05 tests of this file compiling until then" and the `as unknown as ModelAdapters` cast are stale now that task 6 is done.
- `srv/adapters/model/orchestration.adapter.ts:142-143`: an aborted call maps to `model.callFailed` `aborted`. The entry the user sees is still `model.timeout`, because `model-calls.ts` raises the timeout itself (the AC-9 tests pass).
- `srv/orchestrator/storyline-recording.ts:205` takes `recordedOn` from the system clock. This is intended (the date of the recording), not a model value.
- `package-lock.json`, `tsconfig.jest.json` and all new files are untracked or uncommitted. AC-3 and BTP-09 need the lock file in the commit.
- After task 10, re-run `npx jest test/adapters/model test/orchestrator/storyline-run` and the `Hand-written for F-05` grep, and copy the user's AC-25 command, output and elapsed time into this file.
