---
id: F-06
title: Close Workspace app frame: launchpad app, three panes, polling, shared status formatter
priority: Must
status: approved
sources: intent-spec 6 (scene 1, minimum storyline), 7.1, 7.2, 8 (INT-01, INT-03, INT-10, INT-11, INT-12, INT-16 for boundaries), 9.1 (FD-01 to FD-18), 9.2, 9.3, 9.4, 11 (branding, honesty), 13 (history, configuration); architecture-spec 1.2 (app composition, no shared UI code), 2 (AD-02, AD-06, AD-13), 5.1 (Close Workspace), 6.1 to 6.5 (FE-01 to FE-23, quality gates, deviation log), 9 (WorkspaceService, changeCounter), 14 (WP4), 15 (T7, T11); development-standards 7 (UI-01 to UI-08), 8 (I18N-01 to I18N-09), 11 (TEST-04, TEST-05); docs/work/F-05/spec.md (run status values, `PlanStepStatus` `FAILED`)
---

# F-06 Close Workspace app frame: launchpad app, three panes, polling, shared status formatter

## Intent

The controller opens Close Workspace from a tile on the launchpad and recognises it at once as a Fiori app that belongs in the SAP landscape (FD-06, intent 9): History on the left, the selected run in the centre, its conversation on the right (intent 7.2, FD-05). The audience sees on every screen that this is a partner concept prototype, not an SAP product, and that the data is sample data (intent 11, honesty). When agents work in the background, the screen follows on its own, without a reload, so that INT-03 can promise an activity entry within 3 seconds (AD-06). Every status looks and reads the same everywhere, in this app and later in the two Fiori elements apps, because one shared formatter implements the status vocabulary of intent 9.2 and the service delivers the matching criticality (FE-12, FD-07). This item delivers the frame that every later screen item (INT-01 to INT-16) fills: the launchpad app, the three panes with their notices, empty and busy states, run selection, the minimal History list, the run header and read-only thread, polling, and the shared status formatter. It also settles risks T7 (does the responsive splitter page the three panes as intent 7.2 requires) and T11 (AI notice control for the pinned version) before content is built on them.

## Scope

In scope:

- **Launchpad app (FD-06, FE-08; decision 5).** The app starts from a tile named "Close Workspace" on a local launchpad page served in the local run, and uses the launchpad shell bar for title, navigation and user menu; it renders no shell of its own. It declares its inbound navigation so that F-08 can put the tile into the Work Zone site.
- **Three panes (intent 7.2, FD-05, FE-11, FE-20, AD-13).** History left and collapsible, Workspace centre, Conversation right and collapsible, as panes of one responsive splitter. On a narrow screen the Workspace stays visible longest; History moves to paging first, then Conversation.
- **Risks T7 and T11 settled.** The paging behaviour above is confirmed at the start of this item. If it cannot be met, the work stops and the user decides on the fallback of T7 (it needs a specification change and an FD-17 deviation entry). The AI notice control for the read-only thread is settled here (T11, decision 4). The feed-input and quick-decision parts of T7 belong to INT-01 and INT-11.
- **Notices (intent 7.2, intent 11; decision 6).** "Partner concept prototype. Not an SAP product." on every screen, and "Sample data" when the setting `MODE` is `SIMULATED` or the selected run's mode is `SIMULATED`, as non-closable information message strips. The setting `MODE` becomes readable, and only readable, through `WorkspaceService` (contract change).
- **Empty and busy states (FD-10, FE-15).** No pane is ever blank: an illustrated message with a next step when no run is selected or a list is empty; the standard busy indication while data loads.
- **History run list, minimal (decision 3).** The runs of `WorkspaceService`, newest first, each with its title and its status through the shared formatter; selecting one selects the run for the whole app; refreshed every 10 seconds.
- **Run selection (architecture 5.1).** Selecting a run loads the Workspace and the Conversation together from one selection, so that the two panes can never show different runs. The selected run can also be given in the app's URL, which INT-15 needs for its link back from a trace entry (intent 7.1).
- **Workspace header and read-only thread (decision 4).** Workspace: a header with the run's title, company code, fiscal period, mode and run status. Conversation: the run's messages read-only, in sequence, with the AI notice on assistant messages only (intent 9.3, FE-16).
- **Polling (AD-06, architecture 5.1, 9; decision 7).** While a run is selected, its `changeCounter` is read every 2 seconds and the pane contents are refreshed only when the value has changed. The History list is refreshed every 10 seconds. No change-counter reads while no run is selected. When a read fails, all polling stops, the panes keep their content, and one error message box with a Retry action is shown; Retry resumes polling.
- **Shared status formatter and criticality (FE-12, FD-07, intent 9.2; decisions 1, 2).** One formatter turns a status code into the vocabulary text, the semantic state and an SAP icon where the guideline provides one. No view sets a state literal. `WorkspaceService` delivers next to each status of runs, plan steps, agent actions, proposals and handoffs a criticality equal to the formatter's state (contract change). Mapping below.
- **Tooling (architecture 6.3, WP4; decision 8).** UI5 tooling, a TypeScript transpile task, a CAP plugin that serves the app in the local run, and headless OPA5 journeys; the formatter is unit-tested in Jest. The exact package list is in the plan; each dependency gets its own `build(deps)` commit.
- **Guideline articles (FD-01).** The plan names the Fiori guideline article for each element of the frame.

**Status mapping (intent 9.2, with the amendment of decision 1; codes from the enum types).**

| Status of | Code | Text | State |
|---|---|---|---|
| Plan step | `NOT_STARTED` | Not started | Neutral |
| Plan step | `IN_PROGRESS` | In progress | Information |
| Plan step | `NEEDS_DECISION` | Needs your decision | Critical |
| Plan step | `HANDED_OVER` | Handed over | Information |
| Plan step | `DONE` | Done | Positive |
| Plan step | `REJECTED_RETURNED` | Rejected, returned to agent | Negative |
| Plan step | `READY` | Ready to run | Information |
| Plan step | `FAILED` | Failed | Negative |
| Agent action | `IN_PROGRESS`, `DONE`, `FAILED` | In progress, Done, Failed | Information, Positive, Negative |
| Proposal | `PENDING` | Needs your decision | Critical |
| Proposal | `APPROVED` | In progress | Information |
| Proposal | `POSTED` | Approved and posted | Positive |
| Proposal | `REJECTED` | Rejected, returned to agent | Negative |
| Proposal | `REVERSED` | Reversed | Neutral |
| Handoff | `OPEN`, `RESOLVED`, `NEEDS_DECISION` | Handed over, Done, Needs your decision | Information, Positive, Critical |
| Run | `PLANNING`, `RUNNING` | In progress | Information |
| Run | `WAITING_FOR_DECISION` | Needs your decision | Critical |
| Run | `COMPLETED` | Done | Positive |
| Run | `FAILED` | Failed | Negative |

**Amendment of intent-spec 9.2 (decision 1; to be applied to the intent specification by the user, not by this item).** New row in the status vocabulary table, after "Rejected, returned to agent":

`| Reversed | Neutral | Decided proposals that were reversed |`

Out of scope (and the work item that covers it):

- Message input, AI button, suggested prompts, the "New" action, starting a run from the screen, screen-reader announcement of new messages: INT-01, INT-11.
- Plan list and the "Schedule Check" action per step: INT-02, INT-13.
- Activity and Trace tabs: INT-03, INT-08.
- Decision cards, evidence, quick decisions: INT-04, INT-05, INT-11; impact and anomaly on the card: INT-14.
- Key figures and the close summary in the Workspace header: INT-02 (blockers) and INT-09.
- Scene status tag and mapping view: INT-16.
- History filter "Needs action" and "Completed", company code, period and last change in the list, signal marker, list of scheduled checks, link to Agent Governance: INT-12, INT-13, INT-15.
- Statuses of scheduled checks (`ACTIVE`, `CANCELLED`, `ENDED`) and signals: INT-13.
- Link from Agent Governance back to a run: INT-15 (this item only accepts the run in the URL).
- Criticality in the Fiori elements apps: INT-15, INT-10 (they use the service criticality built here).
- Work Zone site, tile content on SAP BTP, deployment to the HTML5 application repository: F-08.
- Walkthrough of every scene against FD-01 to FD-16 and FD-18, including the screen-reader pass: F-07.

## Acceptance criteria

Unless stated otherwise: local run with simulated adapters on the F-02 seed; setting `MODE` = `SIMULATED`, `SCRIPTED` = `true`; local user `controller`; the app opened from its tile on the local launchpad; browser width 1440 px (size XL); theme Horizon light; English. "September run" is seeded run `000000b0-0000-4000-8000-000000000002`, "Close September 2026 for company code 1010", period 09/2026, mode `SIMULATED`, status `COMPLETED`, three messages; "August run" is `000000b0-0000-4000-8000-000000000001`, "Close August 2026 for company code 1010", period 08/2026, status `COMPLETED`. "Storyline run" is a run started through the F-05 start operation for company code 1010, period 10/2026, goal "Close October for company code 1010 and show me what is blocking", with storyline replay. "Polling" means both the 2-second `changeCounter` reads and the 10-second History refresh.

| ID | Given | When | Then |
|---|---|---|---|
| AC-1 | The F-06 branch | `npm run lint` is run | All nine steps pass with exit code 0, including `lint:fiori`, `lint:ui5` and `lint:i18n` over the new app; no suppression comment is added; `git diff main --stat -- tools/lint` is empty. |
| AC-2 | The F-06 branch | `npm test` is run | 0 failed suites, exit code 0; F-01 to F-05 tests still pass; every test of this item carries `(F-06 AC-n)` in its name. |
| AC-3 | `package.json`, `plan.md` and the commit log | `git diff main -- package.json` and `git log main..HEAD --format=%s` are read | Every added dependency is in the package list of the plan approved by the user and was added in its own `build(deps)` commit; nothing else is added (decision 8). |
| AC-4 | The local launchpad page | The user presses the tile "Close Workspace" | The app opens inside the launchpad; the launchpad shell bar shows the title "Close Workspace" and the user menu; the app shows no shell bar or app title bar of its own (FD-06, FE-08; decision 5). |
| AC-5 | The app's descriptor | `npm run lint:fiori` and `npm run lint:ui5` are run, and the descriptor is read | Zero findings; descriptor version 2, `minUI5Version` pinned, no theme in the descriptor (FE-05) and `sap_horizon` set as default theme in the launchpad configuration (plan decision 4, user 2026-12-05), launchpad inbound navigation declared, cozy and compact declared, only allowed libraries (UI-06, FE-01, FE-02, FE-05, FE-08, FE-09). |
| AC-6 | The app is open | The screen is looked at | Three panes side by side in one responsive splitter: History left, Workspace centre, Conversation right; no flexible column layout, tool page or simple form is used (FD-05, FE-11, AD-13). |
| AC-7 | The app is open with the September run selected | The browser width is reduced step by step from 1440 px to 360 px | History moves to paging first, then Conversation; the Workspace stays visible at every width; at 360 px only the Workspace is shown and both other panes are reached through the splitter's paging (intent 7.2, FE-20, FD-15; risk T7). |
| AC-8 | The app is open | The user resizes History and Conversation with the splitter bars, once with the mouse and once with the keyboard only | Both side panes can be made smaller and larger; the Workspace takes the freed space; no content overlaps (intent 7.2 "collapsible"). |
| AC-9 | Setting `MODE` = `SIMULATED`, no run selected | The app opens | Two information message strips without a close button are visible: "Partner concept prototype. Not an SAP product." and "Sample data" (intent 7.2, 11). |
| AC-10 | Setting `MODE` changed to `LIVE` in the local database | The app opens with no run selected, then the September run is selected | With no run selected only "Partner concept prototype. Not an SAP product." is shown; after selecting the September run (mode `SIMULATED`) "Sample data" is shown as well (decision 6). |
| AC-11 | The app is open | No run is selected | The Workspace and the Conversation each show an illustrated message whose text names the next step (select a run in History); no pane is blank (FD-10, FE-15). |
| AC-12 | All rows of `Runs` deleted in the local database | The app opens | History shows an illustrated message with a next step instead of an empty list; Workspace and Conversation show their empty states of AC-11 (FD-10). |
| AC-13 | Service responses delayed by 3 seconds | The app opens and the September run is selected | Each loading pane shows the standard busy indication until its data arrives; no pane is blank meanwhile (FD-10, FE-15). |
| AC-14 | The seed | The app opens | History lists exactly two runs: "Close September 2026 for company code 1010" above "Close August 2026 for company code 1010" (newest first), each with the status "Done" in the Positive state (decisions 1, 3). |
| AC-15 | The app is open | The user selects the September run | The Workspace header shows "Close September 2026 for company code 1010", company code 1010, period 09/2026, mode "Simulated" and status "Done" (Positive); the Conversation shows the run's three messages in order: "Close September for company code 1010 and show me what is blocking", "I have planned the September close for company code 1010 in five steps and started the agents.", "The September close for company code 1010 is ready. All plan steps are done." (decision 4). |
| AC-16 | The September run is selected | The user selects the August run | Workspace and Conversation both switch to the August run ("Close August 2026 for company code 1010", period 08/2026, first message "Close August for company code 1010 and show me what is blocking"); at no point does one pane show the September run while the other shows the August run (architecture 5.1). |
| AC-17 | The September run is selected | The Conversation is looked at | The two assistant messages each carry the AI notice; the user message does not; statuses, company code and period carry no AI notice (intent 9.3, FE-16; decision 4, T11). |
| AC-18 | The app is open | The URL carries the ID of the September run and the page is loaded | The September run is selected in History and shown in both panes, as in AC-15 (intent 7.1, needed by INT-15). |
| AC-19 | The app is open | The URL carries the ID `000000b0-0000-4000-8000-000000000099`, which does not exist | A Fiori message states that the run was not found and that a run can be selected in History; no run is selected; the empty states of AC-11 are shown (FD-09). |
| AC-20 | The keyboard only | The user moves from History to the run list, selects the September run with the arrow keys and Enter, and moves on to the Conversation | Every step is reachable, focus is always visible, and after the selection focus is placed in the Workspace (FD-14, FE-19). |
| AC-21 | The September run is selected and nothing changes in the database | 20 seconds pass | The run's `changeCounter` is read about every 2 seconds (9 to 11 reads); the pane contents are not read again (AD-06). |
| AC-22 | A storyline run is selected while its status is `PLANNING` or `RUNNING`, shown as "In progress" (Information) | The run reaches `WAITING_FOR_DECISION` | Without user action or page reload, the Workspace header shows "Needs your decision" in the Critical state within 3 seconds of the change (AD-06; prerequisite of INT-03). |
| AC-23 | The app is open on the seed with no interaction | A storyline run is started through the F-05 start operation | The new run appears at the top of History, above the September run, within 12 seconds (10-second refresh, AD-06). |
| AC-24 | The September run is selected | The user selects the August run, and later removes the selection | No `changeCounter` read for the September run is made after the switch; with no run selected none is made at all, while History still refreshes every 10 seconds. |
| AC-25 | The September run is selected | The service is stopped, so that the next read fails, and stays stopped for 20 seconds | Polling stops after the first failed read: no further `changeCounter` read and no History refresh is sent while the box is open; exactly one error message box is shown, whose text says that updates have stopped because the service cannot be reached and that Retry resumes them, with the action Retry; History, Workspace and Conversation keep the September run's content (FD-09, FE-14; decision 7). |
| AC-26 | The state of AC-25, the service started again | The user chooses Retry | The box closes; the next `changeCounter` read is sent within 2 seconds and the reads continue every 2 seconds; the History refresh continues every 10 seconds; if `changeCounter` changed during the outage, the panes are refreshed once (decision 7). |
| AC-27 | The state of AC-25, the service still stopped | The user chooses Retry | One read is attempted; it fails; polling stays stopped and exactly one error message box of AC-25 is shown again (never two at a time); the panes keep their content (decision 7). |
| AC-28 | The shared status formatter | A Jest unit test passes every code of the status mapping table | Each returns the text, the semantic state and the SAP icon (or none) given in the table and the plan, including "Reversed" (Neutral) for proposal `REVERSED`; every text comes from an i18n key with a text-type comment (FE-12, FD-07; decision 1). |
| AC-29 | The app's views and controllers | `git grep` for state values (`Success`, `Error`, `Warning`, `Information`, `None`, `Indication`) set directly in views and controllers is run | No match outside the shared formatter; every status shown in AC-14, AC-15 and AC-22 is bound through it (FE-12). |
| AC-30 | The running service | `WorkspaceService` is read for the September run, and a test reads a criticality for every code of the status mapping table | The September run returns status `COMPLETED` with criticality 3 (Positive); for every code the service criticality equals the state the shared formatter gives that code, by the criticality values of the OData UI vocabulary; the criticality cannot be written (architecture 1.2, FE-12; decision 2). |
| AC-31 | The running service as user `controller` | The setting `MODE` is read through `WorkspaceService`; `PATCH` and `DELETE` on it and a read of `AUTO_POST_LIMIT` are sent | `MODE` returns `SIMULATED`; `PATCH` and `DELETE` answer 4xx and the value is unchanged; no other setting is readable through `WorkspaceService` (decision 6). |
| AC-32 | The app's i18n files | `npm run lint:i18n` is run and the files are searched for "SAP" and "Joule" | Zero findings; every key has a text-type comment; the only occurrence of "SAP" is the notice "Partner concept prototype. Not an SAP product."; "Joule" does not occur (FE-18, I18N-02, intent 11 branding). |
| AC-33 | The app with the September run selected | It is opened in `sap_horizon_dark`, `sap_horizon_hcb` and `sap_horizon_hcw`, and in cozy and compact density | All three panes, both message strips and every status are readable with text, in every theme and density; screenshots are stored under `docs/40_screenshots/` (FD-04, FD-15, FE-05, FE-09). |
| AC-34 | The status "Done" of the September run in History | The Horizon light screenshot of AC-33 is viewed in greyscale | The status is still identifiable by its text (FD-07). |
| AC-35 | `plan.md` and `docs/fiori-deviations.md` | Both are read | The plan names a Fiori guideline article for every element of the frame, including the message box of AC-25 (FD-01); the deviation log has no new entry (FD-17). |
| AC-36 | The approved UI test tooling | The headless OPA5 journey of this item is run | It opens the app, checks the two notices, selects the September run and checks AC-15 and AC-16; it passes without a live system or live model (TEST-04, TEST-05; decision 8). |
| AC-37 | The feature branch and `docs/work/STATUS.md` | `git log main..HEAD --format=%s` and the F-06 row are read | Commit subjects follow GIT-01, the branch name follows GIT-02, the F-06 row shows `Done` with the table format unchanged. |

## Rules that apply

| Rule | What it means for this work item |
|---|---|
| R13, R4 | The frame shows statuses, codes and periods as delivered by the service; the formatter maps codes to texts and states only and computes no figure (AC-15, AC-28). |
| R7 | Analogue on the screen: a failed read stops polling and says so; nothing is guessed and no stale refresh continues silently (AC-25 to AC-27). |
| R1, R2, R3, R5, R6, R9, R10, R11, R12 | No new behaviour: the frame has no decision control, no input field and no action that changes data. Amounts at the limit (R1), repeated approval (R6) and text that tries to approve (R11) become testable on screen with INT-04 and INT-11. |
| R8 | Not touched: no model call. |
| FD-01 | Guideline article per element in the plan (AC-35). |
| FD-02, FD-03, FD-16 | Standard controls, no custom CSS, SAP icons only (AC-1, AC-5). |
| FD-04, FD-15 | Four Horizon themes, sizes S to XL, cozy and compact (AC-7, AC-33). |
| FD-05 | Responsive splitter, three panes, paging order (AC-6 to AC-8). |
| FD-06 | Launchpad tile and shell bar (AC-4). |
| FD-07 | Shared status formatter, text with every state, criticality from the service (AC-14, AC-28 to AC-30, AC-34). |
| FD-08 | Retry is the only action of the message box; other actions apply from INT-01 on. |
| FD-09, FE-14 | Run-not-found message and the polling-stopped message box, whose text says what happened and what the user can do (AC-19, AC-25 to AC-27). A message box is one of the permitted message patterns; decision 7 does not conflict with FD-09 or FE-14. |
| FD-10 | Empty and busy states (AC-11 to AC-13). |
| FD-11, intent 9.3 | AI notice on assistant messages only (AC-17). |
| FD-12 | Period and dates bound with framework types; no amounts shown yet. |
| FD-13 | All texts in i18n, guideline wording and capitalisation (AC-32). |
| FD-14 | Keyboard operation and visible focus (AC-20). Screen-reader pass: F-07. |
| FD-17 | No deviation entry (AC-35). |
| FD-18 | Close Workspace is the freestyle app named in AD-02. |
| FE-01 to FE-12, FE-14 to FE-21 | Development rules for the above; FE-13 and FE-22 apply from the first actions and forms (INT-04, INT-10). FE-23 does not apply (freestyle app). |
| UI-01 to UI-08, I18N-01 to I18N-09, TEST-04, TEST-05 | Naming, texts in the app's own i18n, no live system in tests, one UI journey (AC-36). |

## Demo check

Scene: frame for scenes 1 and 2 (no scene yet on its own). The presenter does: press the tile "Close Workspace" on the launchpad; select "Close September 2026 for company code 1010" in History; narrow the browser window. The audience sees: the launchpad shell bar with "Close Workspace"; "Partner concept prototype. Not an SAP product." and "Sample data"; History with the September run above the August run, both "Done"; the Workspace header with company code 1010, period 09/2026, mode Simulated and status "Done"; the run's three messages in the Conversation with the AI notice on the assistant's two; on a narrow window the Workspace stays and History and Conversation are reached by paging. A storyline run started in the background appears in History within 12 seconds and shows "Needs your decision" within 3 seconds of reaching the first decision point.

## Decisions

Answers of the user, 2026-12-05, to the open questions of the first draft.

| # | Decision |
|---|---|
| 1 | Existing 9.2 texts for runs and `APPROVED`; `REVERSED` gets the new text "Reversed" (Neutral) as an amendment of intent-spec 9.2 (text above); scheduled-check codes wait for INT-13. |
| 2 | `WorkspaceService` delivers a criticality per status (contract change); a test checks it equals the formatter's state. |
| 3 | Minimal History run list: title, status, newest first, selection, 10-second refresh. |
| 4 | Workspace header plus the read-only thread with the AI notice on assistant messages (settles T11). |
| 5 | A local launchpad page with one "Close Workspace" tile. |
| 6 | Setting `MODE` exposed read-only; "Sample data" shown if `MODE` or the selected run is simulated. |
| 7 | When a poll fails, polling stops and a message box with a Retry action is shown; Retry resumes polling. |
| 8 | UI5 tooling, TypeScript transpile task, CAP serve plugin, headless OPA5; formatter unit-tested in Jest; exact package list in the plan; each dependency in its own `build(deps)` commit. |
| 9 | Closing the message box without Retry (Escape or the close action): polling stays stopped until a run is selected or the page is reloaded. |
| 10 | Any failed read, the `changeCounter` read or the 10-second History refresh, stops all polling and shows the one message box. |
