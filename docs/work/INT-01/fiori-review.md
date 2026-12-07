# INT-01 Fiori review

Reviewer: fiori-reviewer. Branch feature/20261207_01_state-an-outcome, commit 6089def. Reviewed from code only.

## Lint

| Command | Result |
|---|---|
| `npm run lint:fiori` | 0 errors, 0 warnings |
| `npm run lint:ui5` | no findings |
| `npm run lint:i18n` | 0 errors, 0 warnings |

`docs/fiori-deviations.md` has no rows, so no approver is missing.

Guideline articles: the `fiori` MCP server was unreachable, so the article names in plan.md (UI elements table, "AI Button", "Button", "Generative AI design guidelines: prompt suggestions") are unconfirmed. Each is marked "needs a person" below. I did not rely on memory for what the articles say.

## Rule table

| Rule | Verdict | Evidence |
|---|---|---|
| FD-05, FE-11 pane frame and floorplan | met | One `ResponsiveSplitter` (App.view.xml:12); no FCL, ToolPage or SimpleForm. The Conversation pane is a `Page` with a `List` and an input. |
| FD-01 guideline article per element | needs a person | plan.md:170-189 names articles. They are unconfirmed (MCP unreachable). |
| FD-08, FE-13 actions | met | One Emphasized button in the pane (`sendButton`, :282). Prompt buttons are Transparent (:229-249). Nothing is irreversible, so no confirmation is needed. |
| FD-07, FE-12 status | met | Status is only shown through the shared formatter (formatter.ts:139-153, App.view.xml:58-60, 104-106). Text, state and icon are present. The vocabulary matches 9.2. |
| FD-09, FE-14 messages | needs a person | The Error `MessageStrip` (:252-261) shows `view>/sendError`, which is the raw `error.message` (App.controller.ts:287-288). Whether it says what happened and what to do depends on the service text. This cannot be judged from the view. |
| FD-10, FE-15 empty and busy | met | `noData` is an `IllustratedMessage` on the lists (:45, 178, 205). The Page `busy` covers `isSending` (:158). The transient list `noData` (:205-212) is unreachable because the list is only visible with at least one item (:202). It is dead markup, not a breach. |
| FD-11, FE-16 AI content | met, wording needs a person | Assistant messages carry `aiNotice.text` "Created with AI" through the formatter (:194, formatter.ts:185). The AI icon is on the send button. The suggested prompts only fill the input and never send (controller:120-123). Wording against 9.3 needs a person. |
| FD-12, FE-17 formatting | met (re-review, 504bfa2) | App.view.xml:195 binds `createdAt` with the OData V4 `DateTimeOffset` type, `style: 'medium'`. The transient list (:221) uses `sap/ui/model/type/DateTime`. Both are required at :9. Locale output needs a person. |
| FD-13, FE-18 texts | met | Every text is an i18n key with a type comment (i18n.properties:123-145). No text literals in the view or controller. `lint:i18n` is clean. |
| FD-14, FE-19 accessibility from code | met, operation needs a person | The input has a visible label with `labelFor` (:262). The send button has a tooltip. Prompt buttons use `ariaDescribedBy`. `InvisibleMessage` announces the reply and the error (controller:285, 289). Focus goes to the input on New and after a prompt press (:116, 122). |
| FD-15, FE-20 responsiveness from code | needs a person | Pane `requiredParentWidth` is set (:14, 68, 157). The prompt `HBox` wraps (:228), but a single long `Button` cannot wrap its text. |
| FD-17 deviation log | met | The table is empty. |

## Blocking findings

None. The FE-17 / FD-12 finding (App.view.xml:195, raw `createdAt`) is resolved in commit 504bfa2. Re-review: `lint:fiori` and `lint:ui5` are clean. The change touches only the `core:require` line and the timestamp binding.

**Verdict: PASS**

## Non-blocking notes

- Input placement (the developer's point). The input sits in the page content (:225), after both lists. A long thread pushes it out of view, and the user has to scroll to type. A fixed footer is the usual place for it. No FD or FE rule says so, so this is not blocking. Confirm against the chat or prompt guideline article, and put it in the footer if the article says so (a `Page` footer or `OverflowToolbar`). Decide with the user.
- Long prompt button (the developer's point). `conversation.promptStoryline` is 63 characters. A `sap.m.Button` does not wrap, so at 360 px it will truncate with an ellipsis. Options are shorter text, or a tooltip carrying the full text. This is not blocking, because truncation is only judged on a screen (FD-15).
- Capitalisation: "Message to the Assistant" (i18n.properties:124) against "Send to the assistant" (:133). Use one form. Sender text `sender.assistant` is "Assistant".
- After a send failure, focus is not set deliberately. The announcement covers the screen reader, but keyboard focus stays where it was. After a successful send that opens a run, focus is not set either (FE-19 asks for deliberate focus after a run is selected; the History path does this, the send path does not). Needs a person to judge.
- Dead markup: the transient list `noData` (:205-212).
- Send is both text and AI icon, with a tooltip. Fine. The tooltip only adds "to the assistant".

## Manual walkthrough (needs a person)

1. Themes: sap_horizon, sap_horizon_dark, sap_horizon_hcb, sap_horizon_hcw. Check the Error strip, the Emphasized AI send button and the Transparent prompt buttons. Check contrast and visible focus.
2. Sizes S, M, L, XL (360 px, 600 px, 1024 px and wider). Check pane pop-in, the long storyline prompt button (truncation), the input and button row (`HBox` growth), and the Conversation pane when the panes collapse.
3. Densities cozy and compact. Check the touch size of the send and prompt buttons and the spacing of the input row.
4. Keyboard only. Check the tab order (prompts, input, send), Enter in the input sends, and Enter on a disabled send does nothing. Check that closing the strip with the keyboard works, that focus returns to the input after New and after a prompt press, and that a visible focus indicator shows.
5. Screen reader, one pass. Check that the label is read for the input, that the prompt buttons read with "Suggestions", that the reply and the error are each announced once, and that the Error strip is read.
6. Long thread: send enough messages that the input leaves the viewport. Judge the footer question above.
7. Error wording: provoke each classification failure from the service. Judge FD-09 (what happened, what to do) for every text shown in the strip.
8. AI wording: check the notice and the explanation against intent-spec 9.3.
9. Locale: open a started run in two locales and check the message timestamps (after the blocking fix).
10. Guideline articles: confirm the plan.md names (AI Button, Button, prompt suggestions) once the `fiori` MCP server is reachable.

## Re-review 2 (commit 4e736c1, bundle of non-blocking notes)

Lint: `lint:fiori`, `lint:ui5`, `lint:i18n` all clean. Verdict: **PASS**, no blocking finding. Articles are still unconfirmed (MCP unreachable).

| Change | Rule | Verdict | Evidence |
|---|---|---|---|
| Prompts as `List` of `StandardListItem` (Active, wrapping), labelled by "Suggestions" | FD-08, FD-14, FD-15, FE-19, FE-20 | met from code; operation needs a person | App.view.xml:228-255. `ariaLabelledBy="suggestedPromptsLabel"`. `wrapping="true"` removes the truncation of the long prompt. `itemPress` only fills the input (controller:122-128). No emphasised action added. |
| Prompt keys now `#XLST` | FD-13, FE-18 | met | i18n.properties:138-145 |
| No `noData` on the prompt list | FD-10, FE-15 | met | The list always holds three static items and cannot be empty, so FE-15 does not apply. |
| Each conversation list has its own empty state | FD-10, FE-15 | met | Stored list visible with a run (:170), "No messages yet". Transient list visible without a run (:202), `conversation.emptyText`. |
| Focus after send, failure and run load | FE-19 | met from code; behaviour needs a person | controller:285-310 (`finally` focuses the input unless a new run opens), :196-204 (`focusAfterRunLoad`). |
| Capitalisation kept | FD-13 | needs a person | Label "Message to the Assistant" (title case) against tooltip "Send to the assistant" (sentence case). This is consistent with the app's other labels ("Company Code") and tooltips, but the UI text guideline article is unconfirmed. Not blocking. |

New non-blocking notes:
- The transient list is now visible only without a run (:202). A reply without `run_ID` while a run is selected would be added to a hidden list and only announced. Confirm the service never answers a send in a selected run without `run_ID` (INT-01 D6, Q6). If it can, the reply is not shown (FD-11).
- `finally` focuses the input at once, while the Page is still `busy` (:158). The busy layer may take the focus away. Check on a screen.
- `focusAfterRunLoad = 'input'` stays set if the opened run's data request fails. The next successful load, even one the user starts from History, would then focus the input instead of the Workspace. Low impact.
- `sap.m.StandardListItem` is accepted by `lint:ui5` for 1.148. Confirm it is not deprecated for the pinned version and that the guideline prefers it (the article for a prompt list is unconfirmed).

Manual walkthrough, what changes:
- Prompts are now one Tab stop with arrow-key movement (AC-33), not three buttons. Check Tab, arrows, Enter and Space on a prompt, and the screen reader reading the list as "Suggestions" with item count.
- At 360 px check that the long prompt wraps to several lines and the list row height looks right in cozy and compact.
- Focus: after a failed send, after a reply with no run, after a send that opens a run (once its data shows), after New, and after a History selection (Workspace title). Check that focus is not lost to the busy layer.
- Empty states: no run (transient list text), run without messages (stored list text), and the switch between them.
- Active list items in the four themes: hover, pressed and focus states, high-contrast.
