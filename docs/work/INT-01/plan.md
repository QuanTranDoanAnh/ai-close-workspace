---
id: INT-01
branch: feature/20261207_01_state-an-outcome
parallel-safe: yes, once decisions D1 to D3 are answered (they fix the response shape and the input control)
---

# Plan for INT-01

## Approach

The conversation handler of architecture 5.2 is added as `srv/conversation/` behind a new `sendMessage` action of `WorkspaceService`, following the pattern of the decision actions (`workspace-service.ts` maps `RequestError` to `req.reject`, logic lives in a module). The model only classifies: a new `classify` operation on `ModelPort` returns one message intent, and nothing else, through `model-calls.ts` (time limit, zod validation, counting), like `callSelectTools` (Q2). Everything that decides or calculates is plain TypeScript in `srv/policy/`: masking (Q10), nearest stored message (Q4), extraction of company code and period from the typed text, and the start scope check (Q1, Q3, Q9). The replay adapter classifies by nearest stored message (T9); the mock model service recognises the classification call by its tool set, as it recognises agents today, and answers with the same function and the same example list, so both paths give the same intent (G7, AC-27). The run is started through the existing F-05 `startRun`, extended only so that the first two messages are written in the run's own transaction; the UI follows the F-06 frame (one element context, router `run` route, ChangePoller).

## Contract change

**`db/types.cds`**

```cds
type SettingCode : String(30) enum {
  AUTO_POST_LIMIT; CUSTOMER_RULE; MODE; SCRIPTED; SCENE; PNL_ACCOUNT_RANGES;
  DEFAULT_COMPANY_CODE;    // new (Q1)
  DEFAULT_FISCAL_PERIOD;   // new (Q1)
}
```

`MessageIntent`, `MessageRole`, `ModelUsageConsumer` (`CONVERSATION`) exist and are used unchanged. No new entity, no new element in `db/schema.cds`. `ModelUsageStats.run` stays optional; a row without a run holds calls made with no run (Q6).

**`db/data/closeworkspace-Settings.csv`**: two rows `DEFAULT_COMPANY_CODE;"1010"` and `DEFAULT_FISCAL_PERIOD;"10/2026"`.

**`db/labels.cds`**: no new element, so no new `@title`. The action parameters get labels in `srv/workspace-service.cds` through `db/_i18n` keys:

```properties
#XFLD: Run to which a conversation message belongs; empty when no run is selected
message.runID=Run
#XFLD: Text the controller typed in the conversation
message.inputText=Message
```

**`srv/workspace-service.cds`**

```cds
// Q1: the defaults are readable so that the empty header can show them (widens F-06 decision 6; still read only)
@readonly entity Settings as projection on closeworkspace.Settings
  where code in ('MODE', 'DEFAULT_COMPANY_CODE', 'DEFAULT_FISCAL_PERIOD');

// runID empty: the message may start a new run (architecture 9)
@(requires: 'Controller') action sendMessage(
  runID : UUID   @title: '{i18n>message.runID}',
  text  : String(2000) @title: '{i18n>message.inputText}'
) returns Messages;
```

Return value: a `Messages` record. For a started run it is the stored seq 2 `ASSISTANT` message, with `run_ID` set (the UI navigates to that run). For every other reply (out of scope, Q3, Q5, Q9) it is a transient `Messages` record with `role` `ASSISTANT`, no `run_ID`, `seqNo` null, not stored (Q6; D6). `text` empty or only spaces, or longer than 2,000 characters: 400 with `conversation.textRequired` / `conversation.textTooLong`, nothing called. Classification failures: per D1 (recommended: `req.reject` with the status below and the per-cause text of D2).

**`srv/ports/model.port.ts`** (types only)

```ts
/** Values of closeworkspace.MessageIntent. */
export type MessageIntent = 'START_CLOSE_RUN' | 'ASK_BLOCKERS' | 'EXPLAIN_PROPOSAL' | 'SHOW_EVIDENCE'
  | 'REQUEST_DECISION' | 'SUMMARISE' | 'SCHEDULE_CHECK' | 'OUT_OF_SCOPE';

/** The masked typed text and the intent list only (R8, AC-28). Key is CONVERSATION/1/1; a live adapter ignores it. */
export interface ClassificationRequest {
  key: ModelCallKey;
  text: string;
  intents: MessageIntent[];
  signal: AbortSignal;
}

export interface ModelPort {
  selectTools(...): ...;
  phrase(...): ...;
  /** One intent of the list, nothing else (Q2, R4). */
  classify(request: ClassificationRequest): Promise<ModelResponse<MessageIntent>>;
}
```

**Live request shape** (orchestration adapter): system message = fixed classification instruction; user message = masked text; one strict function tool `classifyMessage` with one parameter `intent` of `enum` = the eight intents. The answer is valid only if it holds exactly one `classifyMessage` call whose `intent` is in the list (zod); otherwise `model.answerInvalid` (AC-18). No run ID, user, permission snapshot or time stamp is passed (AC-28).

**Shared example list**: `srv/adapters/model/message-examples.json`, next to `storyline-responses.json`, read by the replay adapter and by the mock (the mock already reads its stored responses from that folder):

```json
{ "note": "...", "threshold": 0.5, "tokens": { "inputTokens": 0, "outputTokens": 0 },
  "examples": [ { "intent": "START_CLOSE_RUN", "text": "Close October for company code 1010 and show me what is blocking" }, ... ] }
```

Examples exist for all eight intents, including out-of-scope sentences (weather, VAT return, poem, travel, ...). Token numbers: D10. The `threshold` value is tuned by the AC-27 set.

**i18n, service texts (`srv/_i18n/i18n.properties`)**, all with text-type comments; no digits except placeholders (AC-8):

| Key | Type | Text (proposal) |
|---|---|---|
| `run.title` | XTIT | `Close {0} for company code {1}` (unchanged; {0} is now the period name, D9) |
| `period.name` | XFLD | `{0} {1}` ({0} month name, {1} year) |
| `period.month.01` ... `period.month.12` | XFLD | `January` ... `December` |
| `conversation.runStarted` | XMSG | `I started the close of period {0} for company code {1}.` |
| `conversation.assumedCompanyCode` | XMSG | `Company code {0} was used because the goal did not name one.` |
| `conversation.assumedPeriod` | XMSG | `Period {0} was used because the goal did not name one.` |
| `conversation.assumedBoth` | XMSG | `Company code {0} and period {1} were taken from the defaults because the goal named neither.` |
| `conversation.outOfScope` | XMSG | `This is not part of the prototype. It shows the month-end close: state a goal such as closing a period for a company code.` |
| `conversation.companyCodeNotClosable` | XMSG | `Company code {0} cannot be closed here. This prototype closes company code {1} only.` |
| `conversation.periodNotClosable` | XMSG | `Period {0} cannot be closed here. This prototype closes period {1} only.` |
| `conversation.runNotFinished` | XMSG | `"{0}" is not finished yet, so no second run was started. Select it in History to continue.` |
| `conversation.selectRunFirst` | XMSG | `Select a run in History first, then ask again.` |
| `conversation.chooseNewFirst` | XMSG | `A run is selected. Choose New in History first, then state the goal.` |
| `conversation.notAvailableYet` | XMSG | `Questions about a selected run cannot be answered in this version yet.` |
| `conversation.textRequired` | YMSG | `Enter a message.` |
| `conversation.textTooLong` | YMSG | `The message is longer than {0} characters. Shorten it and send it again.` |
| `conversation.failed.<cause>` | YMSG | One per F-11 cause (`timeout`, `callFailed`, `answerInvalid`, `serviceUnreachable`, `deploymentNotFound`, `modelNotAvailable`, `resourceGroupNotAllowed`, `startCheckFailed`, `tooManyRequests`, `requestBlocked`, `replyFiltered`, `hubNotConfigured`), each "Your message could not be processed: <cause>. Nothing was started. <what to do>." (D2) |

**i18n, app (`app/workspace/webapp/i18n/i18n.properties`)**

| Key | Type | Text (proposal) |
|---|---|---|
| `conversation.inputLabel` | XFLD | `Message to the assistant` |
| `conversation.inputPlaceholder` | XFLD | `State a close goal` |
| `conversation.sendButton` | XBUT | `Send` |
| `conversation.sendTooltip` | XTOL | `Send to the assistant` |
| `conversation.promptsLabel` | XFLD | `Suggestions` |
| `conversation.promptStoryline` | XBUT | `Close October for company code 1010 and show me what is blocking` |
| `conversation.promptCloseOctober` | XBUT | `Close October for company code 1010` |
| `conversation.promptStartClose` | XBUT | `Start the month-end close` |
| `conversation.failedTitle` | XTIT | `Message not processed` (if D1 a) |
| `history.newButton` | XBUT | `New` |
| `history.newTooltip` | XTOL | `Start a new run from the conversation` |
| `workspace.emptyText` | YMSG | changed: `Type a close goal in the conversation, or select a run in History.` |
| `conversation.emptyText` | YMSG | changed: `Type a close goal below, or select a run in History.` |
| `workspace.defaultCompanyCode` | XFLD | `Default company code` |
| `workspace.defaultFiscalPeriod` | XFLD | `Default period` |

No text names a mock, hub or simulation; no "SAP" or "Joule" (AC-35).

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 0 | main session | Open branch `feature/20261207_01_state-an-outcome`; set INT-01 to `Planned`/`In progress` in STATUS | `docs/work/STATUS.md` | AC-40 |
| 1 | backend-developer | Contract: the two `SettingCode` values, seed rows, `Settings` projection, `sendMessage` action with labels, `db/_i18n` keys. `npx cds compile srv` clean | `db/types.cds`, `db/data/closeworkspace-Settings.csv`, `db/_i18n/i18n.properties`, `srv/workspace-service.cds` | AC-30, Q1 |
| 2 | backend-developer | Port: `MessageIntent`, `ClassificationRequest`, `classify` on `ModelPort`; add `classify` to every implementer (replay, orchestration, `storyline-recording.ts` RecordingPort and NO_REPLAY: reject/pass through) | `srv/ports/model.port.ts`, `srv/adapters/model/*.ts`, `srv/orchestrator/storyline-recording.ts` | AC-18, AC-28 |
| 3 | test-author | Tests first for tasks 4 to 9 (see next section), including the 60-phrasing set and updated F-02/F-06 expectations (setting list, Settings projection); update the model doubles in `test/helpers/` with `classify` | `test/policy/*.test.ts`, `test/conversation/*.test.ts`, `test/adapters/model/*.test.ts`, `test/mock-model/classification.test.ts`, `test/orchestrator/run-start.test.ts`, `test/db/schema.test.ts`, `test/demo-admin-service.test.ts`, `test/workspace-service-frame.test.ts`, `test/fixtures/classification-phrasings.ts`, `test/helpers/scripted-model.ts`, `test/helpers/model.ts`, `test/helpers/hub-stand-in.ts` | AC-2, all backend ACs |
| 4 | backend-developer | Policy, pure: `maskPersonalData(text)` (e-mail and phone patterns to fixed masks, Q10); `nearestIntent(text, examples, threshold)` (normalised word tokens, digits and stop words ignored, similarity in code, below threshold `OUT_OF_SCOPE`, Q4); `extractGoalValues(text, defaultPeriod)` (company code after "company code", period from month name, `MM/YYYY`, `YYYY-MM`, month name + year; a month without year takes the year of the default period, Q2); `decideStart({extracted, defaults, userCompanyCodes, unfinishedRuns})` returning START with assumed values, or REFUSE with reason `COMPANY_CODE`, `PERIOD` or `UNFINISHED_RUN` (Q1, Q3 a+d, Q9 b, R9) | `srv/policy/personal-data.ts`, `srv/policy/message-match.ts`, `srv/policy/goal-values.ts`, `srv/policy/start-scope.ts` | AC-9, AC-10, AC-11, AC-14, AC-15, AC-25, AC-27, AC-38 |
| 5 | backend-developer | Example list and replay: `message-examples.json` with examples for all eight intents; `ReplayModelAdapter.classify` = `nearestIntent` on the request text, stored tokens (D10); never reads the network | `srv/adapters/model/message-examples.json`, `srv/adapters/model/replay.adapter.ts` | AC-20, AC-27, AC-29 |
| 6 | backend-developer | Live adapter: `OrchestrationModelAdapter.classify` with the request shape above, zod validation of the tool call and intent, F-11 failure mapping unchanged | `srv/adapters/model/orchestration.adapter.ts` | AC-5, AC-16, AC-18, AC-19, AC-28 |
| 7 | backend-developer | Mock model service: recognise the tool set `[classifyMessage]` as consumer `CONVERSATION`, step 1; answer with `nearestIntent` on the user message and the shared list (D7); tokens and delay from a new `classification` entry in `model-data.json`; armed failures at key `CONVERSATION/1/1`; scenarios `server-error-conversation-1-1`, `slow-reply-conversation-1-1` (16,000 ms), `malformed-reply-conversation-1-1` | `mock-model/server.ts`, `mock-model/model-replies.ts`, `mock-model/model-data.json`, `mock-model/scenarios.json` | AC-5, AC-16, AC-17, AC-18, AC-27, AC-29 |
| 8 | backend-developer | Orchestrator: `callClassification(port, text, timeoutMs)` in `model-calls.ts` (15 s limit, prompt-hash log, zod enum check, returns intent and tokens without counting); `countModelCall(runId \| undefined, ...)`; `startRun` gets `StartOptions.model` (an already resolved port, so the readiness check runs once) and `StartInput.messages` written as seq 1 and 2 inside `createRun`'s transaction; export the model port resolution (`resolveModelPort`) from `run-start.ts`; run title with the period name (D9) | `srv/orchestrator/model-calls.ts`, `srv/orchestrator/model-usage.ts`, `srv/orchestrator/run-start.ts`, `srv/orchestrator/texts.ts` | AC-4, AC-5, AC-6, AC-16, AC-17, AC-19, AC-20 |
| 9 | backend-developer | Conversation handler: validate text (400s); resolve the model port (scripted or live with readiness, F-11 texts); mask; classify once; with `runID` set reply per Q5 b; with no run: `START_CLOSE_RUN` extracts values from the typed (unmasked) text, reads defaults and unfinished runs, calls `decideStart`; on START cuts the goal to 500 characters (Q11), starts the run with the user message (intent `START_CLOSE_RUN`, typed text) and the template reply (Q7), counts the classification under the new run; `OUT_OF_SCOPE` replies `conversation.outOfScope`; any other intent replies `conversation.selectRunFirst` (Q5 d); every non-start outcome counts without a run (Q6) and is returned transient; failures per D1/D2, counted never. Wire `sendMessage` in `workspace-service.ts`. Service and conversation texts | `srv/conversation/conversation-handler.ts`, `srv/conversation/replies.ts`, `srv/workspace-service.ts`, `srv/_i18n/i18n.properties` | AC-4, AC-6, AC-7, AC-8, AC-9 to AC-16, AC-18, AC-19, AC-22, AC-24, AC-25, AC-30, AC-35, AC-38, AC-39 |
| 10 | ui-developer | History: "New" button in the History page header; `onNewPress` navigates to `home`, which clears selection, shows empty states and focuses the message input. Empty Workspace header shows the two defaults read from `Settings` | `app/workspace/webapp/view/App.view.xml`, `controller/App.controller.ts`, `i18n/i18n.properties` | AC-23, AC-33, Q1 |
| 11 | ui-developer | Conversation input: input control per D3 with label, `maxLength` 2000, AI entry point submit button, submit disabled while empty or only spaces and while sending, busy indication on the input area and pane during the request, text cleared on success and kept on failure | same files, `model/formatter.ts` (`canSend`) | AC-21, AC-22, AC-31, AC-33, AC-39 |
| 12 | ui-developer | Suggested prompts (Q8 b+d): three transparent buttons above the input, visible with no run selected; press fills the input and focuses it, never submits | same files | AC-26, AC-33 |
| 13 | ui-developer | Sending and replies: call `sendMessage` (OData V4 action, `$direct`); with `run_ID` in the answer navigate to the run, refresh History, show its thread; without, show user message and reply in a transient feed (JSON model, `FeedListItem`, AI notice by role) until the next selection; failure display per D1; announce every new assistant reply once with `sap.ui.core.InvisibleMessage` (polite) | same files | AC-4, AC-8, AC-12, AC-13, AC-16 to AC-19, AC-24, AC-32 |
| 14 | ui-developer | OPA journey `ConversationJourney.ts`: New, type storyline goal, submit, assert new run selected at top of History, header values, two messages, AI notice on the reply only; registered in the OPA test page | `app/workspace/webapp/test/integration/ConversationJourney.ts`, `pages/App.ts`, test page | AC-37, AC-4 |
| 15 | main session | Manual walkthrough: themes, densities, 360 px, keyboard, screen-reader capture, 3-second delay; screenshots (D8) | `docs/40_screenshots/INT-01/` | AC-31 to AC-34 |
| 16 | main session | `npm run lint`, `npm test`, `npm run test:ui`, spec-verifier, fiori-reviewer, STATUS `Done`, commits | `docs/work/INT-01/verification.md`, `docs/work/STATUS.md` | AC-1, AC-2, AC-3, AC-36, AC-40 |

No new dependency (AC-3): zod, the orchestration client and the test runners exist.

## Tests to write first

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-38, R8 | `test/policy/personal-data.test.ts` | E-mail and phone patterns replaced by masks; company code, period and amounts in the storyline goal untouched |
| AC-27, T9 | `test/policy/message-match.test.ts` + `test/fixtures/classification-phrasings.ts` | 30+ close phrasings give `START_CLOSE_RUN`, 30+ out-of-scope give `OUT_OF_SCOPE`; "Approve the accrual of 48,200.00 EUR" gives a non-start intent |
| AC-9, AC-10, AC-11, AC-14, R4 | `test/policy/goal-values.test.ts` | Values only from typed text; "October" resolves to 10/2026 with default 10/2026; missing values undefined; no other input |
| AC-15, AC-25, R9, Q3, Q9 | `test/policy/start-scope.test.ts` | 2000 and 1710 and 11/2026 refused with reason; 1010 outside the user's codes refused (R9); an unfinished run for 1010, 10/2026 refuses; COMPLETED or FAILED does not; assumed flags correct |
| AC-20, AC-29 | `test/adapters/model/replay-adapter.test.ts` | `classify` answers the nearest intent with no network; answer content is an intent only |
| AC-18, AC-28 | `test/adapters/model/orchestration-adapter.test.ts` | Against the hub stand-in: request holds masked text and intent enum only (no UUID, `\S+@\S+`, ISO time stamp, snapshot); malformed answer and unknown intent reject `model.answerInvalid` |
| AC-27, AC-29, mock | `test/mock-model/classification.test.ts` | The 60 phrasings through the mock give the same intents as the replay; replies hold no amount, account, document number, date, company code or period |
| AC-6, AC-4 (title), D9 | `test/orchestrator/run-start.test.ts` | Title "Close October 2026 for company code 1010"; messages seq 1 and 2 written with the run |
| AC-4, AC-6, AC-8, AC-9 to AC-11, AC-20, AC-39 | `test/conversation/send-message.test.ts` | Through OData, scripted: new run 1010, 10/2026, goal text as typed (cut to 500), two messages with roles and intent, one START_RUN by `controller` HUMAN, reply names 1010 and 10/2026 and the assumption, no foreign digits (R4, R13), no model service contacted |
| AC-12, AC-13, AC-15, AC-22, AC-24, AC-25, AC-30, R11 | `test/conversation/send-message-refusals.test.ts` | Each: transient reply with expected key text, run count unchanged, no plan step, trace event or posting; proposal stays PENDING, no `0100000008` (R11); empty text 400; Viewer and Auditor 403 |
| AC-7, R1 | `test/conversation/send-message-storyline.test.ts` | After `settled`, storyline outcome of F-05 AC-6 for the run started by message |
| AC-5, AC-12, AC-16, AC-17, AC-18, AC-19, AC-28, AC-38, R7 | `test/conversation/send-message-mock.test.ts` | Mock path: classification via live adapter, replay not called, CONVERSATION usage row equals mock tokens; server error: one request, reply with cause text, nothing started, not counted; slow reply with fake timers: cancelled at 15 s; malformed: answerInvalid; unknown deployment and no listener: F-11 causes within 15 s; recorded request holds only masks |
| Q1 | `test/workspace-service-frame.test.ts`, `test/db/schema.test.ts`, `test/demo-admin-service.test.ts` | Settings exposes MODE and the two defaults read only; enum lists include the two new codes |
| AC-22 | `test/app/workspace/formatter.test.ts` | `canSend` false for empty, spaces only and while sending |

Every test name carries `(INT-01 AC-n)` and the rule ID where one applies (TEST-03).

## UI elements (UI work only)

The ui-developer confirms each article name with the `fiori` MCP server before writing the view; a changed name is recorded here.

| Element | SAP Fiori guideline article | Standard control |
|---|---|---|
| Message input | Input Field (D3 a) / Feed Input (D3 b) | `sap.m.Input` with `submit`, or `sap.m.FeedInput` |
| AI entry point (submit) | AI Button (Generative AI design guidelines) | `sap.m.Button`, icon `sap-icon://ai`, type Emphasized (the only emphasised action, FD-08), tooltip |
| Suggested prompts | Button (transparent buttons), Generative AI design guidelines: prompt suggestions | `sap.m.Button` type Transparent in an `sap.m.HBox`/`Toolbar` with wrap |
| "New" action | Button; Page header actions (Toolbar Overview) | `sap.m.Button` in `Page/headerContent`, icon `sap-icon://add` |
| Busy state | Busy State / Busy Indicator | control `busy` property on the input area and the Conversation page |
| Failure reply | Message Strip (D1 a) | `sap.m.MessageStrip` type Error above the input |
| Transient and stored replies | Feed List Item; AI Notice | `sap.m.FeedListItem` with `info` = AI notice for role ASSISTANT |
| Empty states | Illustrated Message | `sap.m.IllustratedMessage` (texts changed) |
| Default values in empty header | Object Attribute; Dynamic Page | `sap.m.ObjectAttribute` |
| Announcement | Accessibility (screen reader support) | `sap.ui.core.InvisibleMessage`, mode Polite |

No new entry in `docs/fiori-deviations.md` (AC-36).

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| D1 | How a classification failure (AC-16 to AC-19) reaches the screen; AC-21 needs the UI to tell failure from success | (a) `req.reject` with status (502 call failure, 504 timeout, 503 unreachable, F-11 status for readiness refusals) and the D2 text; the UI shows it in an Error `MessageStrip` above the input and keeps the typed text. SRV-14 conform. (b) Return a transient assistant message and add an element (for example `isFailure`) to `Messages`; schema change. Recommended: (a) |  (a) (user, 2026-12-07) |
| D2 | The F-11 cause texts say "the step stopped, run the step again" or "the run did not start"; wrong advice for a message | (a) New `conversation.failed.<cause>` texts per F-11 cause, same causes, advice "send the message again". (b) Reuse the F-11 texts verbatim. Recommended: (a) |  (a) (user, 2026-12-07) |
| D3 | Submit by Enter (AC-21, AC-33): in `FeedInput` and `TextArea` Enter inserts a line break | (a) Single-line `sap.m.Input` (`submit` on Enter, `maxLength` 2000) plus the AI entry point button; architecture 5.1 allows "a text area with the Fiori AI button". (b) `FeedInput`; "Enter" in AC-21/33 read as Enter on the focused post button. Recommended: (a) |  (a) (user, 2026-12-07) |
| D4 | Where Q3 and Q9 refusals apply; F-05 AC-12 allows a second run through `startRun` (REPL, recording) | (a) Conversation path only; `startRun` unchanged. (b) Inside `startRun`; F-05 AC-12 test changes. Recommended: (a) |  (a) (user, 2026-12-07) |
| D5 | Source of the closable scope of Q3 (only 1010 and 10/2026) | (a) Equal to the settings `DEFAULT_COMPANY_CODE` and `DEFAULT_FISCAL_PERIOD`. (b) Constants in `srv/policy/start-scope.ts`. Recommended: (a) |  (a) (user, 2026-12-07) |
| D6 | Replies with a run selected (Q5 b) | (a) Not stored, transient like Q6. (b) Stored in the selected run's thread (adds thread writes before INT-11). Recommended: (a) |  (a) (user, 2026-12-07) |
| D7 | Q4 "the mock uses the same list" | (a) The mock imports `srv/policy/message-match.ts` and reads `srv/adapters/model/message-examples.json`. (b) The mock gets its own copy of the matching code. Recommended: (a) |  (a) (user, 2026-12-07) |
| D8 | Screenshots of AC-34 go to `docs/40_screenshots/`, which no subagent may write (`roles.json`) | (a) Main session captures them and runs the manual checks of AC-31 to AC-34. (b) Add the folder to the ui-developer's write area (configuration change). Recommended: (a) |  (a) (user, 2026-12-07) |
| D9 | F-05 renders the run title as "Close 10/2026 for company code 1010"; AC-4 requires "Close October 2026 ..." | (a) Period name from i18n month keys; REPL-started runs get the same title. (b) Keep F-05 and title only conversation runs. Recommended: (a) |  (a) (user, 2026-12-07) |
| D10 | Token counts of a scripted classification (F-10: stored counts) | (a) Fixed stored counts in `message-examples.json`, equal to the mock's `classification` entry. (b) 0, like a hand-written response. Recommended: (a) |  (a) (user, 2026-12-07) |

## Verification

```
npx jest test/policy test/conversation test/adapters/model test/mock-model test/orchestrator/run-start.test.ts
npm test
npm run lint
npm run test:ui
git diff main --stat -- tools/lint
git diff main -- package.json
```

## Tests written

<Filled in by test-author.>
