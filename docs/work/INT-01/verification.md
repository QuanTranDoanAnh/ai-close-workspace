---
id: INT-01
verdict: PASS
verified-against: feature/20261207_01_state-an-outcome @ 6089def
date: 2026-12-07
---

# Verification of INT-01

Verdict PASS for AC-1 to AC-30, AC-35 to AC-39. AC-31 to AC-34 are pending manual evidence (plan task 15). AC-40 is pending the main session (STATUS row still `In progress`).

## Acceptance criteria

Test names carry `(INT-01 AC-n)`; files are under `test/`.

| ID | Verdict | Evidence |
|---|---|---|
| AC-1 | Met | `npm run lint`: all nine steps pass (es, format, types, cds, files, fiori, i18n, btp, ui5). `git diff main --stat -- tools/lint` prints nothing. |
| AC-2 | Met | `npm test`: 70 suites passed, 1902 tests passed, exit 0. |
| AC-3 | Met | `git diff main -- package.json`: only an `auditor` mocked user (role `Auditor`) added; no dependency. |
| AC-4, AC-6, AC-8 to AC-11, AC-20, AC-39 | Met | `conversation/send-message.test.ts`, `conversation/conversation-texts.test.ts`, `policy/goal-values.test.ts`, `policy/start-scope.test.ts`; handler `srv/conversation/conversation-handler.ts:160-175` (start), `:136-140` (goal cut to 500). |
| AC-5, AC-16 to AC-19, AC-28, AC-38 | Met | `conversation/send-message-mock.test.ts`, `adapters/model/orchestration-adapter.test.ts`, `orchestrator/model-calls-classification.test.ts`; masking before classify at `conversation-handler.ts:84`. |
| AC-7 | Met | `conversation/send-message-storyline.test.ts`. |
| AC-12 to AC-15, AC-22, AC-24, AC-25, AC-30 | Met | `conversation/send-message-refusals.test.ts` (Viewer, Auditor 403; 400 on blank text; proposal stays PENDING; no `0100000008`). |
| AC-14, AC-29 | Met | Intent is the only model output (`ModelPort.classify` returns `MessageIntent`); values come from `extractGoalValues(text, defaults.fiscalPeriod)` at `conversation-handler.ts:152`; replay and mock reply tests in `adapters/model/replay-adapter.test.ts`, `mock-model/classification.test.ts`. |
| AC-21 | Met in the UI; not on the server | UI blocks a second submit: `app/workspace/webapp/controller/App.controller.ts:263` (`canSend`, `isSending`), text kept on failure (`:290-296`), cleared on success (`:277`); `test/app/workspace/formatter-send.test.ts`. A second sequential start is refused by Q9 (AC-25 tests). Two concurrent requests are not guarded or tested; see notes. |
| AC-23, AC-26, AC-37 | Met | `npm run test:ui`: PASS 7/7 including `ConversationJourney.ts`. |
| AC-27 | Met | `policy/message-match.test.ts`, `mock-model/classification.test.ts` with `test/fixtures/classification-phrasings.ts` (32 close, 32 out-of-scope). |
| AC-31 to AC-34 | Pending manual evidence | Plan task 15. The announcement call exists at `App.controller.ts:310` (`InvisibleMessage`, Polite); `view.xml:158` sets busy on the Conversation page. Not a failure. |
| AC-35 | Met | `lint:i18n` 0 findings; `conversation/conversation-texts.test.ts`; grep for SAP and Joule in the app and service i18n files finds only the "Not an SAP product" notice. |
| AC-36 | Met | Plan lists an article per element; `docs/fiori-deviations.md` is not in the diff. |
| AC-40 | Pending | Commit subjects conform (`feat(conversation): ...`, `docs(docs): ...`); branch name conforms; STATUS row still `In progress` (main session sets `Done`). |

## Behavioural rules

| Rule | Test | Boundary covered | Verdict |
|---|---|---|---|
| R4, R13 | `policy/goal-values`, `replay-adapter`, `mock-model/classification`, `send-message` (R4 named) | Model returns intent only; values from typed text and defaults; reply has no foreign digits | Met |
| R7 | `send-message-mock` (error, slow 15 s, malformed, unknown deployment, unreachable) | One request, nothing started, not counted | Met |
| R8 | `policy/personal-data`, `send-message-mock`, `orchestration-adapter` | Recorded request holds masks only; stored user message is as typed | Met |
| R9 | `policy/start-scope`, `send-message-refusals` | Company code outside permissions refused | Met |
| R11 | `send-message-refusals` | No run selected, "Approve the accrual..." changes nothing | Met |
| R1 | `send-message-storyline` | 25,000.00 posted, 48,200.00 held | Met |
| R6 | AC-25 tests (Q9) | Sequential second start refused | Met; concurrency see notes |

## Checks run

| Command | Result line |
|---|---|
| `npm run lint` | all nine steps `pass` |
| `npm test` | Test Suites: 70 passed, 70 total; Tests: 1902 passed, 1902 total |
| `npm run test:ui` | PASS 7/7, passed=7 failed=0 |

## Scope and architecture

- Files changed outside the plan: `docs/work/F-11/spec.md` (amended AC-3, user-approved), `srv/orchestrator/request-error.ts` (support for the new texts), `package.json` (auditor user, recorded correction).
- Behaviour no criterion asks for: none found.
- Tests changed to fit the implementation: updated F-02/F-06 expectations (settings list, `Settings` projection) as the plan says; no weakened assertion seen.
- Decisions or calculations outside `srv/policy/`: none. Masking, matching, extraction and start scope are in `srv/policy/`. The AI SDK is imported only in `srv/adapters/model/orchestration.adapter.ts`. No `process.env` or `console` in `srv/`, `mock-model/` or the app. No credentials. No SAP or Joule identity in app or service texts (the shell-bar logo is excluded by user decision).

## Blocking findings

None.

## Notes (not blocking)

- AC-21 server side: `handleMessage` reads the unfinished runs (`conversation-handler.ts:153`) and then starts the run (`:160`) with no lock. Two concurrent requests that both read before either creates a run would both start one. The UI prevents it and the plan states the gap. A server guard would make R6 hold under concurrency.
- STATUS row and AC-31 to AC-34 remain for the main session.
