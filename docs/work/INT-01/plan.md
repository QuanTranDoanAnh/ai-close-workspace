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

**`db/labels.cds`**: no new element, so no new `@title`. The action parameters get no labels: CDS-16 and F-02 AC-8 keep labels out of `srv/`, and the freestyle app labels its input with its own i18n text (user, 2026-12-07).

**`srv/workspace-service.cds`**

```cds
// Q1: the defaults are readable so that the empty header can show them (widens F-06 decision 6; still read only)
@readonly entity Settings as projection on closeworkspace.Settings
  where code in ('MODE', 'DEFAULT_COMPANY_CODE', 'DEFAULT_FISCAL_PERIOD');

// runID empty: the message may start a new run (architecture 9)
@(requires: 'Controller') action sendMessage(
  runID : UUID,
  text  : String(2000)   // no parameter labels: CDS-16, F-02 AC-8 (user, 2026-12-07)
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
| `conversation.inputLabel` | XFLD | `Message to the Assistant` |
| `conversation.inputPlaceholder` | XFLD | `State a close goal` |
| `conversation.sendButton` | XBUT | `Send` |
| `conversation.sendTooltip` | XTOL | `Send to the assistant` |
| `conversation.promptsLabel` | XFLD | `Suggestions` |
| `conversation.promptStoryline` | XLST | `Close October for company code 1010 and show me what is blocking` |
| `conversation.promptCloseOctober` | XLST | `Close October for company code 1010` |
| `conversation.promptStartClose` | XLST | `Start the month-end close` |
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
| Suggested prompts | List; Standard List Item; Generative AI design guidelines: prompt suggestions | `sap.m.List` of three `sap.m.StandardListItem`, type Active, `wrapping` on, labelled by the "Suggestions" label |
| "New" action | Button; Page header actions (Toolbar Overview) | `sap.m.Button` in `Page/headerContent`, icon `sap-icon://add` |
| Busy state | Busy State / Busy Indicator | control `busy` property on the input area and the Conversation page |
| Failure reply | Message Strip (D1 a) | `sap.m.MessageStrip` type Error above the input |
| Transient and stored replies | Feed List Item; AI Notice | `sap.m.FeedListItem` with `info` = AI notice for role ASSISTANT |
| Empty states | Illustrated Message | `sap.m.IllustratedMessage` (texts changed) |
| Default values in empty header | Object Attribute; Dynamic Page | `sap.m.ObjectAttribute` |
| Announcement | Accessibility (screen reader support) | `sap.ui.core.InvisibleMessage`, mode Polite |

No new entry in `docs/fiori-deviations.md` (AC-36).

ui-developer, tasks 10 to 14 (2026-12-07): the `fiori` and `ui5` MCP servers did not connect in this session, so the article names above are not confirmed by them; they were kept unchanged. Control APIs were checked against `@sapui5/types` 1.148. `conversation.failedTitle` was not added: the Error `MessageStrip` of D1 carries the service text without a title. The send button shows text and the AI icon; its tooltip adds "to the assistant".

ui-developer, Fiori review notes (2026-12-07): the prompts are `StandardListItem`s with `wrapping`, because a `sap.m.Button` cannot wrap and the 63-character storyline prompt truncated at 360 px; pressing an item fills the input with its title. The prompt texts are typed XLST (list items, sentence style, equal to the goal typed). Capitalisation: "assistant" is a common noun, so it is capitalised in the title-case field label (`Message to the Assistant`) and lower case in the sentence-style tooltip and comments. Focus (FE-19): after a failed or transient send it returns to the input at once; after a send that opens a run it goes to the input once the run's data is shown. The Conversation pane shows the stored thread list only with a run selected and the transient list only without one, so each list's `noData` is reachable: the transient list carries the no-run empty state, the stored list the no-messages state. MCP servers still unreachable; article names unconfirmed.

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

Written by test-author for task 3 on 2026-12-07, before tasks 4 to 9. Run: `npx jest test/policy test/conversation test/adapters/model test/mock-model/classification.test.ts test/orchestrator/model-calls-classification.test.ts test/orchestrator/run-start-messages.test.ts test/app/workspace/formatter-send.test.ts --maxWorkers=2`. Every test name carries `(INT-01 AC-n)` or `(INT-01 Q/D-n)` and the rule ID where one applies. Full run: 70 suites, 1,704 tests, 367 failed at run time plus 7 suites that do not compile yet; every failure is an INT-01 test; no F-01 to F-11 test fails.

| File | Tests | Criteria | Result now | Why it fails |
|---|---|---|---|---|
| `test/policy/personal-data.test.ts` | 14 | AC-28, AC-38, Q10, R8 | suite fails to compile | module `srv/policy/personal-data` missing |
| `test/policy/goal-values.test.ts` | 50 | AC-4, AC-9 to AC-11, AC-13 to AC-15, AC-27, AC-38, Q2, R4 | suite fails to compile | module `srv/policy/goal-values` missing |
| `test/policy/start-scope.test.ts` | 22 | AC-4, AC-9 to AC-11, AC-15, AC-25, Q1, Q3, Q9, D5, R6, R9 | suite fails to compile | module `srv/policy/start-scope` missing |
| `test/policy/message-match.test.ts` | 76 | AC-12, AC-13, AC-27, Q4, T9, R4, R11 | suite fails to compile | module `srv/policy/message-match` missing |
| `test/adapters/model/replay-adapter.test.ts` (appended) | 76 | AC-4, AC-12, AC-13, AC-20, AC-27, AC-29, D10, T9, R4, R11, R13 | 76 failed | `message-examples.json` missing; `classify` stub rejects `model.replayMiss` |
| `test/adapters/model/orchestration-adapter.test.ts` (appended) | 20 | AC-5, AC-16 to AC-19, AC-28, Q2, R4, R7, R8, R13 | 20 failed | `classify` stub sends no request |
| `test/mock-model/classification.test.ts` | 75 | AC-5, AC-12, AC-16 to AC-18, AC-27, AC-29, AC-31, D7, D10, T8, R4, R7, R13 | 75 failed | mock answers 404 to `classifyMessage`; scenarios `*-conversation-1-1` missing |
| `test/orchestrator/model-calls-classification.test.ts` | 13 | AC-5, AC-14, AC-16 to AC-18, AC-28, Q6, R4, R7, R8, R13 | suite fails to compile | `callClassification` not exported; `countModelCall(undefined, ...)` not accepted |
| `test/orchestrator/run-start-messages.test.ts` | 10 | AC-4, AC-5, AC-6, AC-7, AC-19, D9, R1 | suite fails to compile | `StartInput.messages` and `StartOptions.model` missing |
| `test/conversation/send-message.test.ts` | 31 | AC-4 to AC-6, AC-8 to AC-11, AC-20, AC-28, AC-38, AC-39, Q1, Q6, Q7, Q10, Q11, D5, D9, D10, G1, G7, R4, R8, R13 | 31 failed | `sendMessage` answers 501 (no handler), no run starts |
| `test/conversation/send-message-refusals.test.ts` | 52 | AC-12 to AC-15, AC-22, AC-24, AC-25, AC-30, AC-39, Q3, Q5, Q6, Q9, D6, R4, R6, R7, R9, R11 | 47 failed, 5 passed | 501, missing `conversation.*` texts; the 5 that pass are already met by the task 1 contract: 403 for viewer and alice (`@requires`), 400 for 2,001 characters (CAP length check of `String(2000)`) |
| `test/conversation/send-message-storyline.test.ts` | 6 | AC-7, F-06 AC-22, R1, R9, R13 | 6 failed | no run starts by message |
| `test/conversation/send-message-mock.test.ts` | 36 | AC-5, AC-7, AC-12, AC-16 to AC-19, AC-28, AC-38, D1, D2, G1, R7, R8, R13 | 36 failed | 501; scenarios `*-conversation-1-1` and `conversation.failed.*` texts missing |
| `test/conversation/conversation-texts.test.ts` | 76 | AC-4, AC-8, AC-35, D2, D9, FD-09, R4, R7 | 76 failed | `conversation.*` and `period.month.*` keys missing |
| `test/app/workspace/formatter-send.test.ts` | 7 | AC-4, AC-21, AC-22, R6 | suite fails to compile | `formatter.canSend` missing |
| `test/db/schema.test.ts` (updated) | 1 changed | F-02 AC-6, Q1 | passes | enum list now holds the two new codes |
| `test/demo-admin-service.test.ts` (updated) | 1 changed, 1 new | F-02 AC-10, F-04 AC-2, Q1 | pass | eight setting codes; defaults 1010 and 10/2026 |
| `test/workspace-service-frame.test.ts` (updated) | 1 changed, 2 new | F-06 AC-31, AC-23, Q1 | pass | Settings lists MODE and the two defaults, read only |

Helpers and fixtures: `test/fixtures/classification-phrasings.ts` (32 close phrasings with expected company code and period, 32 out-of-scope phrasings, the AC-12, AC-13 and AC-38 texts); `test/helpers/conversation.ts` (send, footprint, runless usage, wait for agent work, example list reader); `test/helpers/scripted-model.ts` (stubs replaced: `classify` answers scripted `intents`, records `kind: 'classify'`; `MESSAGE_INTENTS`); `test/helpers/hub-stand-in.ts` (`classifyMessage` maps to `CONVERSATION`; `classifyReply`); `test/helpers/mock-model.ts` (`spyOnReplay` also counts `classify`).

Signatures the tests fix where the plan left them open (backend-developer, tasks 4, 8, 9):

- `extractGoalValues(text, defaultPeriod): { companyCode?: string; fiscalPeriod?: string }`, period as `MM/YYYY`.
- `decideStart({ extracted, defaults: { companyCode, fiscalPeriod }, userCompanyCodes, unfinishedRuns })` with `unfinishedRuns: { id, title, companyCode, fiscalPeriod, status }[]`; entries with status `COMPLETED` or `FAILED` are ignored by the function. Result `{ kind: 'START', companyCode, fiscalPeriod, assumed: { companyCode: boolean; fiscalPeriod: boolean } }` or `{ kind: 'REFUSE', reason: 'COMPANY_CODE' | 'PERIOD' | 'UNFINISHED_RUN', ... }`.
- `nearestIntent(text, examples: { intent, text }[], threshold): MessageIntent`; a similarity equal to the threshold matches.
- `maskPersonalData(text): string`, one fixed mask per kind (all e-mails mask alike, all phones alike).
- `callClassification(port, text, timeoutMs): Promise<{ value: MessageIntent; inputTokens: number; outputTokens: number }>`; an answer that is not one of the eight strings rejects `model.answerInvalid`.
- `countModelCall(undefined, 'CONVERSATION', tokens)` writes one row without run per consumer.
- `StartInput.messages?: { role: 'USER' | 'ASSISTANT'; text: string; intent?: MessageIntent }[]`; `StartOptions.model?: ModelPort`.
- `formatter.canSend(text?: string, isSending?: boolean): boolean` (default export, called with the text source as `this`).
- Failure statuses (D1): call failure and unreadable answer 502, timeout 504, unreachable 503, readiness refusals with the F-11 status (unknown deployment 400). Reply texts `conversation.failed.<cause>` contain "could not be processed" and "Nothing was started".
- Transient replies (Q6, D6) come back with `role` `ASSISTANT`, `run_ID` null, `seqNo` null; out-of-scope and other non-start replies are counted as one `CONVERSATION` call without run with the stored tokens.

Criteria left manual or to other owners: AC-1, AC-2, AC-3, AC-40 (commands, main session); AC-8 AI notice on the reply only, AC-21 busy indication and text kept after failure, AC-23, AC-26, AC-37 (OPA journey, ui-developer task 14); AC-31 to AC-34 (main session task 15: 3-second delay, announcement capture, keyboard walk, themes, densities, 360 px, screenshots); AC-36 (read plan and deviation log). AC-21 concurrent double submit on the server is not tested; the UI blocks it and Q9 refuses a sequential second start (tested under AC-25).

Notes for the main session:

1. AC-30 names Auditor, but the `[development]` mocked users have no Auditor; the tests use `viewer` and CAP's default `alice`. An `auditor` mocked user is a configuration change (`package.json`), not made here.
2. AC-35 says no text names a hub; the F-11 cause `hubNotConfigured` (D2) will likely name the generative AI hub, as `model.hubNotConfigured` does. The text test checks SAP, Joule, mock and simulation only; decide whether "hub" is allowed for that one cause.
3. D1 names 502 for a call failure but no status for an unreadable answer (AC-18); the tests expect 502.
4. Some out-of-scope phrasings share words with close requests ("Prepare the VAT return for company code 1010", "File the tax declaration for company code 1710"); the example list and threshold must be tuned so both sets pass on replay and mock alike.
5. The `canSend`, `callClassification` and `startRun` extension tests sit in new files (`formatter-send`, `model-calls-classification`, `run-start-messages`) so that the existing files keep compiling until the code exists.

## Decisions recorded during implementation

- Launchpad shell logo (user, 2026-12-07): the SAP logo in the launchpad shell bar stays. It is the logo of the host launchpad, not the prototype's own identity; the app keeps the notice "Partner concept prototype. Not an SAP product." on every page (G6). Reviewers do not report it as a finding.
