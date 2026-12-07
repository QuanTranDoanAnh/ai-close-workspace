---
id: INT-01
verdict: PASS
verified-against: feature/20261207_01_state-an-outcome @ 6089def
date: 2026-12-07
---

# Verification of INT-01

Verdict PASS for AC-1 to AC-40. AC-1 to AC-30 and AC-35 to AC-39 by tests and checks; AC-31 to AC-34 and AC-24 by the manual walkthrough of the user on 2026-12-07 (plan task 15); AC-40 by the main session.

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
| AC-24 (on screen) | Met | Manual walkthrough by the user, 2026-12-07, on `main` @ 33f5def with `npm run mock-model` and `npm run watch:mock-model`: September selected, storyline goal submitted, "choose New first" reply, no new run, History count unchanged. |
| AC-31 | Met | Manual walkthrough by the user, 2026-12-07, model service delays on: busy indication on the Conversation until the reply arrived, no blank pane. Code: `view.xml:158` (busy), `App.controller.ts:310`. |
| AC-32 | Met | Manual walkthrough by the user, 2026-12-07, with a screen reader: the new assistant reply was announced once (`InvisibleMessage`, Polite, `App.controller.ts:310`). |
| AC-33 | Met | Manual walkthrough by the user, 2026-12-07, keyboard only: New, input, Enter, suggested prompt all reachable; focus visible; input has an accessible label. |
| AC-34 | Met | Manual walkthrough by the user, 2026-12-07: `sap_horizon_dark`, `sap_horizon_hcb`, `sap_horizon_hcw`, cozy (touch emulation) and compact, and 360 px paging all readable and usable. Screenshots were not added to `docs/40_screenshots/INT-01/`; the result rests on the user's report. |
| AC-35 | Met | `lint:i18n` 0 findings; `conversation/conversation-texts.test.ts`; grep for SAP and Joule in the app and service i18n files finds only the "Not an SAP product" notice. |
| AC-36 | Met | Plan lists an article per element; `docs/fiori-deviations.md` is not in the diff. |
| AC-40 | Met | Commit subjects conform (`feat(conversation): ...`, `docs(docs): ...`); branch name conforms; STATUS row set to `Done` by the main session on 2026-12-07. |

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
