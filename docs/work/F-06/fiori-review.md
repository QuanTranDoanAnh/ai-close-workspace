# F-06 Fiori review

Reviewer: fiori-reviewer agent, 2026-12-05. Scope: `git diff main...HEAD -- app` on `feature/20261205_05_close-workspace-frame` (commit 3de7876), against intent-spec 9.1 (FD-01 to FD-18), 9.2, 9.3 and 11, and architecture-spec 6 (FE-01 to FE-23). Screenshots in `docs/40_screenshots/F-06/` were viewed.

**Limit of this review.** The `ui5` and `fiori` MCP servers did not connect in this session. No guideline article could be opened. Where a verdict depends on guideline text or a control API, the item says "needs a person" and names the article. None of those items is marked met.

**Verdict: PASS.** No FD or FE rule is broken by what the code shows. There are 4 non-blocking findings. Finding N1 is a gap against intent 11 and spec AC-9, not against an FD or FE rule, and should be decided before F-06 is set to Done.

## Automated checks

| Command | Result |
|---|---|
| `npm run lint:fiori` | `check-fiori: 0 error(s), 0 warning(s)`, exit 0 |
| `npm run lint:ui5` | `UI5 linter report: Success! No findings detected.`, exit 0 |
| `npm run lint:i18n` | `check-i18n: 0 error(s), 0 warning(s)`, exit 0 |

## Rule table

Paths are relative to `app/workspace/webapp/` unless stated otherwise.

| Rule | Verdict | Evidence |
|---|---|---|
| FD-01 Guideline first | needs a person | `docs/work/F-06/plan.md` "UI elements" table names an article for every element, including both message boxes. The article names were not confirmed with the `fiori` MCP server; `verification.md` records this as unverified. |
| FD-02 / FE-02 / FE-03 Standard controls, allowed libraries, no HTML | met | `view/App.view.xml:1-8` uses the `sap.m`, `sap.f`, `sap.ui.layout` and `sap.ui.core.mvc` namespaces only. `manifest.json:51-56` lists libraries. `sap.ushell` is a development-only library in `ui5.yaml` (sandbox launchpad). No HTML and no DOM access in the controllers. Lint passes. |
| FD-03 / FE-04 No custom styling | met | Only `class="sapUiTinyMarginBottom"` is used (`view/App.view.xml:66,74`). There is no CSS file. |
| FD-04 / FE-05 Horizon and the other themes | met in code; needs a person on screen | No theme in the descriptor. `sap_horizon` is set in `ui5.yaml` (flp `theme`). There are no colour or size literals. The dark, HCB and HCW themes (AC-33) have no screenshots yet. |
| FE-01 SAPUI5 pinned | met (pin); needs a person (LTM status) | `ui5.yaml` `1.148.13` and `manifest.json:50` `minUI5Version 1.148.13`. Whether 1.148 is the current long-term maintenance version could not be confirmed. |
| FD-05 / FE-11 Responsive splitter | met | `view/App.view.xml:10-155`: one `ResponsiveSplitter`, three `SplitPane`s holding `Page` / `DynamicPage` / `Page`. No FCL, `ToolPage` or `SimpleForm`. |
| FD-06 / FE-08 Launchpad, no own shell | met | `manifest.json:25-37` declares the inbound `CloseWorkspace-display`. The view has no `ShellBar` and no app title bar. `frame-september-1440.png` shows the launchpad shell bar with "Close Workspace". |
| FE-06 Project structure | met | Component-based, async (`Component.ts:12` `IAsyncContentCreation`), XML view, routing and models in the manifest. |
| FE-07 TypeScript | met | Typed events (`App.controller.ts:71`, `:62`). No `any`. |
| FE-09 / FD-15 Densities | met in code; needs a person on screen | `manifest.json:58-61` declares cozy and compact. There is no compact screenshot. |
| FE-10 CSP | met | No inline script, no `eval`, no external resource. |
| FE-12 / FD-07 Status through shared formatter, text plus state plus icon | met | `model/formatter.ts:51-138` maps every status to an i18n text, a state and an icon. `view/App.view.xml:36-41` and `:98-105` bind `text`, `state` and `icon` through the formatter. There is no state literal in the view. Positive/Critical/Negative/Information icons: `sys-enter-2`/`alert`/`error`/`information` (`formatter.ts:24-27`). |
| 9.2 Status vocabulary | met | `i18n/i18n.properties:27-55` match the 9.2 texts word for word, including the amendment "Reversed". The mapping in `formatter.ts:89-124` matches the spec table. |
| FD-07 greyscale | needs a person | AC-34: in `frame-september-1440.png`, "Done" is readable as text. A greyscale check of the Horizon light screenshot is still open. |
| FD-08 / FE-13 Actions | met for the actions present; see N2 | The frame has no buttons of its own. The polling box has one action, Retry, emphasised (`App.controller.ts:185-194`). The run-not-found box has the default OK (`:151`). |
| FD-09 / FE-14 Messages | met (pattern); needs a person (Message Box article) | `MessageBox.error` is used for run-not-found (`App.controller.ts:151`) and for polling stopped (`:185`). Both texts say what happened and what to do (`i18n.properties:100,103`). Whether an error box with only a Retry action and no Close button meets the Message Box article: see N2. |
| FD-10 / FE-15 Empty and busy | met; see N3 | `IllustratedMessage` is the `noData` of History (`App.view.xml:25-32`) and of Conversation (`:132-139`) and is the Workspace content without a run (`:110-116`). Each has a title and a next step. `busy` is set per pane from the binding events (`:13`, `:49`, `:121`; `App.controller.ts:80-99`, `:114`). `busyIndicatorDelay` is not set, so the control default (1000 ms) applies. |
| FD-11 / FE-16 / 9.3 AI notice | met for placement; needs a person for control and wording | The notice is shown only for `role = ASSISTANT` (`formatter.ts:185-187`, `App.view.xml:147`). Statuses, company code and period carry none. Two points need the "AI Notice" article for 1.148 (T11): whether `FeedListItem` `info` is the control the guideline names, and whether "Created with AI" (`i18n.properties:70`) is the guideline wording. |
| 9.3 AI button, explanation | not applicable | There is no input and no proposal in F-06 (INT-01, INT-04). |
| FD-12 / FE-17 Formatting | met | `timestamp="{createdAt}"` (`App.view.xml:148`) gets the OData V4 `DateTimeOffset` type from metadata. The screenshot shows a locale-formatted date ("Oct 1, 2026, 3:30:00 PM"). `fiscalPeriod` is `String(7)` and is shown as delivered, with no manual formatting. There are no amounts. |
| FD-13 / FE-18 Texts | met (keys, types); see N3 and N4 | Every visible text is an `{i18n>}` binding or comes from `getText`, and every key has a text-type comment (lint). Capitalisation: titles and labels use title case ("Company Code"). Statuses and messages use sentence case. Texts that need wording approval: see N4. |
| FD-14 / FE-19 Accessibility | met in code; needs a person on screen | After a selection, focus goes deliberately to `workspaceDynamicPageTitle` (`App.controller.ts:131-134`). The lists are inside titled `Page`s. There are no inputs and no icon-only buttons. Announcing new messages is out of scope (INT-01). Keyboard and screen-reader operation need a person. |
| FD-15 / FE-20 Responsive | met in code; needs a person on screen | `requiredParentWidth` 1024 / 0 / 600 and `demandPane` (`App.view.xml:12,48,120`), with `defaultPane="workspaceSplitPane"` (`:10`). History pages first, then Conversation (verification table). There are no tables, so pop-in does not apply. |
| FD-16 / FE-21 Icons | met | Only `sap-icon://` icons are used (`formatter.ts:24-27`). Illustrations use the `sapIllus-*` types. |
| FE-22 Forms | not applicable | There is no form. |
| FD-18 / FE-23 Fiori elements first | met | Freestyle is covered by AD-02 (architecture-spec line 114). |
| FD-17 / Deviation log | met | `docs/fiori-deviations.md` has no rows, so no row lacks an approver. |
| Intent 11 Branding (texts) | met | The only "SAP" in the app texts is `notice.prototype` (`i18n.properties:82`). "Joule" does not occur. |
| Intent 11 Branding (shell logo) | needs a person | The local sandbox `flp.html` shows the SAP logo in the shell bar (`frame-september-1440.png`). The app itself renders no logo. See N1b. |
| Intent 11 Honesty ("sample data on every screen") | not met (spec, not an FD/FE rule) | See N1. |

## Blocking findings

None. No finding breaks an FD or FE rule.

## Non-blocking findings

**N1 Notices are not on every screen (intent 11 Branding/Honesty, spec Scope "on every screen", AC-9).**
Both message strips are in the Workspace `DynamicPageHeader` (`view/App.view.xml:58-79`). This has two consequences:
- (a) Below 1024 px History is a separate page, and below 600 px Conversation is too. Those pages show neither notice (`App.view.xml:13`, `:121`). The 360 px screenshots (`t7-width-360-page-1.png`, `-page-2.png`) show History and Conversation pages with no notice. They were taken before task 9 added the strips, so no current screenshot shows the strips at narrow widths.
- (b) The header can be collapsed by clicking the title or the collapse arrow (visible in `frame-september-1440.png`). Collapsing it hides both notices on every width.

This breaks no FD or FE rule. It does miss the wording of intent 11 and the spec. Options for the main session and the user:
- keep the strips in the Workspace header and record this reading of "every screen";
- move them to the `DynamicPage` content area, so they are not collapsible;
- add the prototype notice to the History and Conversation pages as well.

Any placement needs the "Message Strip" and "Dynamic Page Layout" articles (needs a person).

**N1b SAP logo in the local launchpad shell (intent 11 Branding).**
This comes from the `@sap-ux/preview-middleware` sandbox, not from the app. It is acceptable for local development. If the local launchpad is ever shown to an audience, the logo is an SAP identity on the screen. The Work Zone site of F-08 must set its own logo. Record that the demo is presented only from the F-08 site.

**N2 Polling-stopped message box has no Close button (FD-08, FD-09; decision 9; needs the "Message Box" article).**
`App.controller.ts:185-187`: `actions: [MessageBox.Action.RETRY]` replaces the default Close. Escape is then the only way to dismiss the box without Retry. On a touch device without a keyboard there is no way to leave the box open-ended, as decision 9 intends. The plan's UI table says "close by Escape or the close action", but no close action exists. Adding `MessageBox.Action.CLOSE` after Retry would match the plan. A person must confirm against the Message Box article whether an error box needs a Close action. It is not marked blocking, because the guideline text could not be read.

**N3 The Conversation empty state is wrong for a run with no messages (FD-10, FD-13).**
`conversationIllustratedMessage` (`App.view.xml:133-138`) is the `noData` for two cases: no run selected, and a selected run with no messages. In the second case it says "No conversation selected / Select a run in History to see its conversation." (`i18n.properties:22,25`). That is not true in that case. This cannot happen on the seed, because every run has messages, and it is not reachable in F-06. Re-check it with INT-01. Also, "Runs appear here once a close is started from the conversation." (`i18n.properties:13`) names a step that is not possible until INT-01. That is acceptable as a forward reference.

**N4 Texts without a source need wording approval (FD-13).**
These have no source in the spec or 9.2/9.3:
- `mode.live` "Live" (`:61`)
- `sender.user` "You" (`:64`)
- `sender.assistant` "Assistant" (`:67`)
- `appDescription` (`:7`, typed `YINS`, which fits a description less well than an instruction; no fitting type exists in I18N-02)
- `conversation.emptyTitle` and `conversation.emptyText` (`:22,25`)

Wording and capitalisation follow the UI text guidelines as far as code shows. "Assistant" is neutral, with no SAP or Joule name. A person must approve them, preferably against the "UI Text Guidelines" article and with the partner manager for `appDescription`.

**Other notes (no action needed):**
- `busyIndicatorDelay` relies on the control default (FE-15 names the property; the default applies).
- At 1440 px the three panes are equal (469 px each). Workspace has no minimum width: it was 129 px after a drag (`ac8-mouse-resize.png`). Whether the main area should start wider is a judgement for the "Responsive Splitter" article.
- Below 1024 px, selecting a run on the History page sets focus on the Workspace title, which is on another page. A person must check what the keyboard and screen-reader user experiences there (FD-14).

## Manual walkthrough list (needs a person)

1. **FD-01:** open each article in the plan's UI table (1.148 guideline version) and confirm the name and that the element follows it.
2. **T11 / FD-11 / FE-16:** "AI Notice" article for 1.148. Confirm `FeedListItem` `info` as the notice control and "Created with AI" as the wording.
3. **N1:** decide the placement of the two notices (every page, non-collapsible) with the "Message Strip" and "Dynamic Page Layout" articles. Then take new screenshots at 1024, 800, 600 and 360 px with the September run selected, all pages.
4. **N1b:** confirm the demo is never shown from the local sandbox launchpad, or that its logo is replaced.
5. **N2:** "Message Box" article. Decide whether an error box needs Close next to Retry. Test dismissing it on touch.
6. **AC-33 / FD-04:** all three panes, both strips and every status in `sap_horizon`, `_dark`, `_hcb`, `_hcw`, with screenshots.
7. **FD-15:** cozy and compact density at sizes S, M, L and XL with a run selected (the current T7 screenshots show the empty frame only).
8. **AC-34 / FD-07:** greyscale check of the Horizon light screenshot.
9. **AC-20 / FD-14:** keyboard only. History list, arrow keys and Enter, focus visible and landing on the Workspace title, on to the Conversation, splitter bars. Repeat in paged mode (below 1024 px).
10. **FD-14:** one screen-reader pass of the frame (list selection, status announcement, message boxes). Scheduled for F-07.
11. **AC-8:** judge "no content overlaps" at minimum Workspace width with real content.
12. **AC-13 / FD-10:** with 3-second delayed responses, check that the busy indication appears per pane and that no pane is blank.
13. **AC-25 to AC-27:** see the polling-stopped box on screen: wording, only one box at a time, Retry behaviour.
14. **N4 / FD-13:** approve the texts without a source, including `appDescription` on the tile.
15. **FE-01:** confirm 1.148 is the current long-term maintenance version and that the guideline version matches it.
