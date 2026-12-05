---
id: F-06
verdict: FAIL
verified-against: feature/20261205_05_close-workspace-frame at 3de7876
date: 2026-12-05
---

# Verification of F-06

In progress. Tasks 4 and 5 (backend-developer) are recorded below; the other tasks fill in their sections.

## Task 4

Status: done. Commits (one package each, table order; `git log main..HEAD --format=%s`):

| Commit | Subject | Package and place |
|---|---|---|
| fbfa134 | `build(deps): add cds-plugin-ui5` | `cds-plugin-ui5 ^0.17.5`, root dev |
| b4243fa | `build(deps): add ui5-test-runner` | `ui5-test-runner ^6.2.0`, root dev |
| 543037c | `build(deps): add @ui5/cli to the workspace app` | `@ui5/cli ^4.1.0`, `app/workspace` dev; plus `app/workspace/package.json` (`closeworkspace-workspace`, private, no `dependencies`) and root `"workspaces": ["app/workspace"]` |
| 7d5bf65 | `build(deps): add ui5-tooling-transpile` | `ui5-tooling-transpile ^3.14.1`, `app/workspace` dev |
| 349306b | `build(deps): add preview middleware` | `@sap-ux/preview-middleware ^1.2.54`, `app/workspace` dev |
| 10a39e6 | `build(deps): add puppeteer` | `puppeteer ^26.0.0`, root dev |
| 52a5a47 | `build(deps): pin @sapui5/types to 1.148` | `@sapui5/types` `^1.154.0` → `~1.148.13` (installed 1.148.13), root dev |
| 43002a1 | `build(workspace): add the test:ui script` | script only |

- App package layout: `cds-plugin-ui5` README ("Usage", "Configuration") finds UI5 projects in `app/` and resolves their middleware through the UI5 tooling, which reads the app's own `package.json`; the app `package.json` plus root `workspaces` is kept as planned. `@sap-ux/preview-middleware` installed under `app/workspace/node_modules` (not hoisted).
- Mount path (`node_modules/cds-plugin-ui5/README.md`, "Mount Path"): `metadata.name` of `app/workspace/ui5.yaml`, so `/vn.fsoft.sap.ai.closeworkspace.workspace`. Override possible in `ui5.yaml` `customConfiguration.cds-plugin-ui5.mountPath` or root `cds.cds-plugin-ui5.modules.workspace.mountPath`; none set.
- Decision 6: no switch needed. README section "JEST" and `node_modules/cds-plugin-ui5/cds-plugin.js` line 18: `if (process.env.NODE_ENV === "test" && process.env.JEST_WORKER_ID && process.env.CDS_PLUGIN_UI5_ACTIVE !== "true")` the plugin skips itself. Nothing added to the `cds` or `jest` block.
- `test:ui` (flags from `npx ui5-test-runner --help`: `--start`, `--start-wait-url`, `--url`, `--browser-basic-auth-username`, `--report-dir`):
  `ui5-test-runner --start "cds-tsx serve" --start-wait-url <page> --url <page> --browser-basic-auth-username controller --report-dir gen/ui-test-report`, with `<page>` = `http://localhost:4004/vn.fsoft.sap.ai.closeworkspace.workspace/test/opaTests.qunit.html` (default OPA5 path of the preview middleware, its README line 74). **Unverified**: the journey (task 7) does not exist yet. Open points for task 11: whether basic auth with user `controller` and an empty password is accepted by the mocked auth, and the default `--start-timeout` of 30 s when UI5 libraries are fetched on first run.
- `npm run lint:types` after the types pin: exit 0 (`tsc --noEmit -p tsconfig.json`, `tsc --noEmit -p app/workspace/tsconfig.json`, no errors). `npm run lint:ui5`: `Success! No findings detected.`
- `npm test` before (main state plus the F-06 tests written first, failing): `Tests: 39 failed, 698 passed, 737 total`, `Time: 143.164 s`. After all commits: `Test Suites: 39 passed, 39 total`, `Tests: 865 passed, 865 total`, `Time: 83.396 s`. No slowdown from the plugin; the earlier run was slower because of the failing suites.
- `npm run lint` after all commits: all nine steps `pass`.

### Task 4 follow-up (local run and test:ui)

- 88b91ae `fix(workspace): serve only the workspace app in the local run`: root `cds.cds-plugin-ui5.modules` sets `admin.configFile` to `ui5-not-served-until-int-10.yaml` and `governance.configFile` to `ui5-not-served-until-int-15.yaml` (files that do not exist; `findUI5Modules.js` then skips the folder). `npx cds watch` started (`preview-middleware Initialized for app vn.fsoft.sap.ai.closeworkspace.workspace`); port 4004 was held by another process, so it listened on 49696, where `GET /vn.fsoft.sap.ai.closeworkspace.workspace/test/flp.html` gave 302 and then 200 (`?sap-ui-xx-viewCache=false`). Server stopped afterwards.
- fe1ef81 `fix(workspace): make test:ui start and stop its own server on windows`. Causes found in `node_modules/ui5-test-runner/dist`: `Command.parse` runs a `--start` value as a raw executable without a shell unless it is `node`, `npm` or a script name from `package.json`; `cds-tsx` is a `.cmd` shim on Windows, so `"cds-tsx serve"` could not start (exit 127). The runner refuses a basic-auth user without a password. The 300 s timeout with `watch` was not reproduced; the likely cause is that port 4004 was already taken: `cds watch` then reports EADDRINUSE and moves to an arbitrary port, so the wait URL on 4004 never reaches the new server. The fix: `--start serve:ui-test` (new script `cds-tsx serve --port 4044`, a dedicated port), `--start-wait-url` and `--url` on 4044, `--start-timeout 180000`, `--browser-basic-auth-password mocked`. On Windows the runner stops the process tree with `taskkill /F /T`.
- `npm run test:ui` from a clean state: exit 0 after 87 s, `PASS   4/4  http://localhost:4044/vn.fsoft.sap.ai.closeworkspace.workspace/test/opaTests.qunit.html`, `Tests completed: passed=4 failed=0 tests=4`. Port 4044 was free afterwards.
- After both commits: `npm test` gave `Test Suites: 39 passed, 39 total`, `Tests: 865 passed, 865 total`, `Time: 52.519 s`. `npm run lint`: all nine steps `pass`.

## Task 5

Status: done, commit a33399d `feat(srv): expose status criticality and the mode setting`.

- `srv/workspace-service.cds` as in plan "Contract change" (five `statusCriticality` case expressions, `Settings` projection `where code = 'MODE'`, actions unchanged).
- `npx cds compile srv --to edmx` without `-s` exits 1 ("Found multiple service definitions"); run as `npx cds compile srv --to edmx -s WorkspaceService`: exit 0, `<EntitySet Name="Settings" EntityType="WorkspaceService.Settings"/>`, and `<Annotation Term="Core.Computed" Bool="true"/>` on `Runs`, `PlanSteps`, `AgentActions`, `Proposals`, `Handoffs` `/statusCriticality` (all `Edm.Int32`).
- `npm run lint:cds`: `check-cds-model: 0 error(s), 0 warning(s)`.
- `npx jest test/workspace-service-frame.test.ts test/workspace-service.test.ts`: `Test Suites: 2 passed, 2 total`, `Tests: 61 passed, 61 total`.

## Task 6 (remaining part): local run and T7 spike

Status: done. Risk T7 settled: the splitter pages as intent 7.2 requires.

- Local run: `npx cds-tsx watch` with `CDS_PLUGIN_UI5_MODULES='{"admin":{"configFile":"none.yaml"},"governance":{"configFile":"none.yaml"}}'`. Without that variable the server stops at start: `Error: Unable to find source directory 'webapp' in application project vn.fsoft.sap.ai.closeworkspace.admin` (`app/admin/ui5.yaml` and `app/governance/ui5.yaml` exist without a `webapp/`, commit 13b704c). The variable points the plugin at a config file that does not exist for those two folders, so it skips them. **Open for the main session**: make this permanent in root `package.json` `cds.cds-plugin-ui5.modules` (same JSON, read by `node_modules/cds-plugin-ui5/lib/findUI5Modules.js` lines 31-37), or give the two stubs a `webapp/`.
- `app/workspace/package.json` gained `"version": "0.1.0"`: the UI5 tooling refuses a project without it (`Error: Missing or empty 'version' attribute in package.json at ...\app\workspace`). No dependency changed.
- Server ready line: `server listening on { url: 'http://localhost:4004' }`, `preview-middleware Initialized for app vn.fsoft.sap.ai.closeworkspace.workspace`; first start 122 s (UI5 1.148.13 libraries fetched into the user cache).
- **Served URL of the local launchpad**: `http://localhost:4004/vn.fsoft.sap.ai.closeworkspace.workspace/test/flp.html#Shell-home` (tile "Close Workspace"), app intent `...#CloseWorkspace-display`. The page redirects once to `flp.html?sap-ui-xx-viewCache=false#...`. OPA5 page: `/vn.fsoft.sap.ai.closeworkspace.workspace/test/opaTests.qunit.html` (200).
- Names verified at runtime: `ui5-tooling-transpile-task`/`-middleware` (`Component.js` served transpiled to `sap.ui.define`), `preview-middleware` keys `flp.path`, `flp.intent.object/action`, `flp.theme` (`data-sap-ui-theme="sap_horizon"` in the served page), `test: - framework: OPA5` (journey picked up as `modulesToRequire = [".../test/integration/FrameJourney"]`), routing `runs/{runId}` (AC-18 below), `requiredParentWidth="0"` accepted and kept the Workspace at every width.
- Corrected in this round: illustration types `sap-illus-NoEntries`/`sap-illus-NoData` rendered no image; the enum values are `sapIllus-NoEntries`/`sapIllus-NoData` (`@sapui5/types` `sap.m.d.ts` line 41012, 41002). `sap.ui.fullWidth: true` added (the app was letterboxed in the launchpad). The splitter got only content height (317 px of 690 px); `sap.m.App` as root control now gives it the full height (measured 1536x690), without any size literal.
- Known launchpad console noise (not from the app): `library-preload.js` 404 (sources served unbundled), `fioriSandboxConfig.json` 404, `flexibility-bundle.json`/`changes-bundle.json` 404, deprecation errors of the classic `sap.ushell` sandbox homepage.

T7 check (headless Chrome via puppeteer, viewport set exactly, empty frame; the Chrome extension window could not be resized because it is maximised at 1536 CSS px). Pane widths in px, `missing` = not rendered on the visible page:

| Viewport | History | Workspace | Conversation | Pager buttons | Screenshot |
|---|---|---|---|---|---|
| 1440 | 469 | 469 | 469 | 0 | `docs/40_screenshots/F-06/t7-width-1440.png` |
| 1024 | paged | 504 | 504 | 2 | `t7-width-1024.png` |
| 800 | paged | 392 | 392 | 2 | `t7-width-800.png` |
| 600 | paged | 600 | paged | 3 | `t7-width-600.png` |
| 360 | paged | 360 | paged | 3 | `t7-width-360.png` |
| 360, page 2 / 3 | 360 / paged | paged | paged / 360 | 3 | `t7-width-360-page-1.png`, `t7-width-360-page-2.png` |

History pages first (already at 1024, the `requiredParentWidth` value itself), Conversation second (at 600), the Workspace is the default page and is visible at every width (AC-7, FE-20). With a run selected the same check belongs to task 12.

AC-8 at 1440 px (same script, widths History/Workspace/Conversation): start `[469,469,469]`; History bar ArrowLeft x10 `[369,569,470]`; ArrowRight x20 `[529,409,470]`; Conversation bar ArrowRight x10 `[529,509,370]`; ArrowLeft x20 `[529,269,610]`; mouse drag of the History bar -150 `[371,427,610]`, +300 `[669,129,610]`. Both side panes shrink and grow by keyboard and mouse; the Workspace takes the freed space. The focused bar shows the standard focus outline (`ac8-keyboard-resize.png`). There is no minimum Workspace width (129 px after the drag, `ac8-mouse-resize.png`): a person must judge "no content overlaps" with real content (task 12).

## Task 7: OPA5 journey

Status: done. Files `app/workspace/webapp/test/integration/FrameJourney.ts`, `app/workspace/webapp/test/integration/pages/App.ts` (TypeScript; no extra init file needed, the preview middleware generates `opaTests.qunit.js`). It starts the local launchpad page in a frame on `#CloseWorkspace-display`, so the app is opened through the launchpad intent.

Tests: `shows both notices and lists the seeded runs newest first (F-06 AC-9, AC-14, AC-36)`, `shows the September header and its thread with the AI notice on assistant messages only (F-06 AC-15, AC-17, AC-36)`, `switches Workspace and Conversation together to the August run (F-06 AC-16, AC-36)`, `selects the run given in the URL (F-06 AC-18, AC-36)`. Matchers use control IDs and `I18NText`; run titles, company code, periods and message texts are the F-02 seed values (constants in `pages/App.ts`).

Failing first (before task 9), `npx ui5-test-runner --url .../test/opaTests.qunit.html --browser-basic-auth-username controller --browser-basic-auth-password mocked --report-dir gen/ui-test-report` against the running server: `FAIL 0/5`, `Tests completed: passed=0 failed=4 tests=5`.

## Task 9: frame content

Status: done. Files: `app/workspace/webapp/view/App.view.xml`, `controller/BaseController.ts` (new), `controller/App.controller.ts`, `Component.ts`, `manifest.json`, `i18n/i18n.properties`, `model/formatter.ts` (one function added: `sampleDataVisible`, so the controller holds no mode code).

- Elements as in the plan's "UI elements" table: `Page` + `List` (`SingleSelectMaster`) of `ObjectListItem` with `ObjectStatus` from the formatter; `sap.f.DynamicPage` with the two `MessageStrip`s (`Information`, `showCloseButton="false"`), `ObjectAttribute`s and the run `ObjectStatus`; `Page` + `List` of `FeedListItem` (`info` = AI notice, `timestamp` bound to `createdAt` with the OData V4 metadata type); `IllustratedMessage` as `noData` and as Workspace content without a run; `busy` per pane from the binding events; `MessageBox.error` for an unknown run.
- **T11, unconfirmed by the MCP server**: the `ui5` and `fiori` MCP servers did not connect in this session (connect timeout). The AI notice follows the plan's proposal: `FeedListItem` `info` with `aiNotice.text` "Created with AI" on assistant messages only. No control outside the FE-02 allow-list was needed. To be confirmed against the "AI Notice" guideline article for 1.148 (fiori-reviewer or a later session with the MCP server).
- Runtime fixes found while checking: the router starts after `rootControlLoaded()` (with async content creation the URL route fired before the controller attached its handlers, AC-18 failed); History selection is restored on `updateFinished` (items do not exist yet at `dataReceived`); `BaseController.getModel` falls back to the component model in `onInit`; the "Sample data" composite binding needs `targetType: 'any'` on `mode` (FormatException otherwise); the explicit `DateTimeOffset` type on `timestamp` raised FormatException, the V4 metadata type is used instead; `supportedLocales: [""]`, `fallbackLocale: ""` for the single i18n file.
- Look at 1440 px with the September run selected: `docs/40_screenshots/F-06/frame-september-1440.png` (header 1010, 09/2026, Simulated, Done; three messages, "Created with AI" on the two assistant messages). Unknown run `...000000000099` in the URL: `frame-run-not-found.png` (message box "The run could not be found. Select a run in History.", empty states shown). In that case the 404 and the History read share one `$batch` and the History read is retried in a second `$batch` (console: "HTTP request was not processed because the previous request failed"); History still lists both runs.
- After a selection focus is on `workspaceDynamicPageTitle` (`document.activeElement` = `...--workspaceDynamicPageTitle-focusSpan`).

## Task 10: polling wiring

Status: done in `App.controller.ts`. Ports: `readChangeCounter` = a fresh absolute context binding `/Runs(<ID>)` with `$select: 'changeCounter'`, `$$groupId: '$direct'`, read and destroyed per tick; `refreshRun` = refresh of the splitter's element binding; `refreshHistory` = `requestRefresh()` of the History list binding; `showStopped` = one guarded `MessageBox.error(getText('polling.stopped'), { actions: [RETRY], emphasizedAction: RETRY })`, Retry calls `poller.retry()`, Escape leaves it stopped. Route handlers call `selectRun(runId)` / `selectRun(undefined)`; `onExit` destroys the poller.

Observed in the local run: `GET /odata/v4/workspace/Runs(000000b0-0000-4000-8000-000000000002)?$select=changeCounter` about every 2 s while the September run is selected, switching to `...0001` after selecting August, no pane `$batch` in between while the counter stays the same. AC-21 to AC-27 on screen (message box, Retry, stopped service) remain for task 12.

## Task 11: gates

- `npx jest test/app`: `Test Suites: 2 passed, 2 total`, `Tests: 128 passed, 128 total`.
- `npm test`: `Test Suites: 39 passed, 39 total`, `Tests: 865 passed, 865 total`, `Time: 55.138 s`.
- `npm run lint`: all nine steps `pass` (es, format, types, cds, files, fiori, i18n, btp, ui5); `lint:ui5` `Success! No findings detected.`, `check-fiori: 0 error(s), 0 warning(s)`, `check-i18n: 0 error(s), 0 warning(s)`.
- OPA5 journey (AC-36), runner in URL mode against `npx cds-tsx watch` (with the variable above): `PASS 4/4`, `Tests completed: passed=4 failed=0 tests=4`, exit 0.
- **`npm run test:ui` as committed does not run** (exit 127): `OptionValidationError: invalid use of browserBasicAuthUsername: browserBasicAuthUsername requires browserBasicAuthPassword`. Mocked auth accepts any password for `controller` (`curl -u controller:x .../Runs` gives 200), so a non-secret placeholder works (`--browser-basic-auth-password mocked`). Two further problems with its `--start`: `--start "cds-tsx serve"` fails on Windows with `Start command failed with exit code -4058` (ENOENT; the runner spawns the name directly unless it is an npm script name, `node_modules/ui5-test-runner/dist/Command.js` lines 33-44), and `--start watch` (npm script) started the server, which mounted the app but did not reach `server listening` within `--start-timeout 300000` (`Timeout while waiting for .../opaTests.qunit.html`, cause not found). Package.json is outside this agent's scope; the main session decides the script (for example: start the server separately and run the runner in URL mode with the password placeholder).
- `git grep` AC-29 (state attributes; state literals outside the formatter): no output. AC-6 (`FlexibleColumnLayout|ToolPage|SimpleForm|core:HTML`): no output. AC-32 (`sap|joule`, case-insensitive, in `app/workspace/webapp/i18n`): one line, `notice.prototype=Partner concept prototype. Not an SAP product.`
- `git diff main --stat -- tools/lint`: no output. `git diff main -- docs/fiori-deviations.md`: no output.
- `git diff main --stat -- package.json app/workspace/package.json`: `app/workspace/package.json | 10`, `package.json | 9` (task 4 commits); uncommitted change only `"version": "0.1.0"` in `app/workspace/package.json`.
- The local launchpad sandbox shows its own shell logo in the shell bar (`flp.html` of `@sap-ux/preview-middleware`); the app renders no logo or SAP name of its own. For the main session to judge against the branding rule (the Work Zone site of F-08 sets its own).

## Spec verification (spec-verifier, 2026-12-05)

Verified against `feature/20261205_05_close-workspace-frame` at 3de7876, `git diff main...HEAD`. Commands run by the verifier in this session.

### Gates

- `npm run lint`: exit 0; `pass` for es, format, types, cds, files, fiori, i18n, btp, ui5; `check-cds-model`, `check-files`, `check-fiori`, `check-i18n`, `check-btp` each `0 error(s), 0 warning(s)`; ui5 linter `Success! No findings detected.`
- `npm test`: `Test Suites: 39 passed, 39 total`, `Tests: 865 passed, 865 total`, `Time: 96.627 s`.
- `npx jest test/app test/workspace-service-frame.test.ts test/workspace-service.test.ts`: `Test Suites: 4 passed`, `Tests: 189 passed`.
- `npm run test:ui`: not re-run by the verifier; main session reports `PASS 4/4` (also recorded under Task 4 follow-up).
- `git diff main --stat -- tools/lint`: empty. `git diff main -- docs/fiori-deviations.md docs/deviations.md`: empty.
- Suppressions added (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `ui5lint-disable`, `prettier-ignore`) in `git diff main...HEAD`: none.
- Plan greps for AC-29 (plan "Verification", lines 323-324): both print nothing (exit 1). The broader pattern `type="Information"` matches only the two `MessageStrip`s (`App.view.xml:63`, `:71`), which are message types the plan excludes explicitly.
- AC-6 grep `FlexibleColumnLayout|ToolPage|SimpleForm|core:HTML|style=` in `app/workspace/webapp`: nothing.
- AC-32 grep `sap\b|joule` (case-insensitive) in `app/workspace/webapp/i18n`: one line, `i18n.properties:82 notice.prototype=Partner concept prototype. Not an SAP product.`

### Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | lint output above; `tools/lint` diff empty; no suppression added. |
| AC-2 | Met | `npm test` 39/39, 865/865. Every `it`/`it.each`/`opaTest` in `test/app/workspace/*.test.ts`, `test/workspace-service-frame.test.ts` and `FrameJourney.ts` carries `(F-06 AC-n)` (the one multi-line `it.each` at `formatter.test.ts:170-171` carries it on its name line). Changed F-02 test `workspace-service.test.ts:63` now `(F-02 AC-9, F-06 AC-31)`, expected list gains `Settings` (contract change of plan, not a test bent to fit). |
| AC-3 | Met | `git diff main...HEAD -- package.json app/workspace/package.json`: exactly the seven packages of plan table lines 174-180 (decisions needed 1-3 answered at plan lines 303-305); one `build(deps)` commit each (fbfa134, b4243fa, 543037c, 7d5bf65, 349306b, 10a39e6, 52a5a47). |
| AC-4 | Manual, open | Screenshots show the launchpad shell bar with "Close Workspace" and the user menu, but the tile press is not recorded. |
| AC-5 | Met | lint:fiori and lint:ui5 zero findings; `manifest.json`: `_version` 2.0.0, `minUI5Version` 1.148.13, no theme, inbound `CloseWorkspace-display`, `contentDensities` cozy and compact, libs `sap.m`, `sap.f`, `sap.ui.core`, `sap.ui.layout`; `ui5.yaml:32` `theme: sap_horizon`. |
| AC-6 | Met | `App.view.xml:10-155` one `ResponsiveSplitter` with History, Workspace, Conversation `SplitPane`s; grep above empty; `frame-september-1440.png`. |
| AC-7 | Manual, open | T7 table (task 6) on the empty frame only; `requiredParentWidth` 1024 / 0 / 600 at `App.view.xml:12,48,120`. The t7 screenshots predate task 9 (no notices, History empty); re-check with the September run selected. |
| AC-8 | Manual, open | Task 6 measurements on the empty frame; "no content overlaps" with real content not yet judged. |
| AC-9 | Met | Fix round 1 (N1, plan decision 7): OPA `shows the notices on every page and lists the seeded runs newest first (F-06 AC-9, AC-14, AC-36)` checks `I18NText`, `showCloseButton` = false and the container of each strip, before any selection: `prototypeMessageStrip` and `sampleDataMessageStrip` inside `workspaceContentVBox` (DynamicPage content, not the collapsible header), `historyPrototypeMessageStrip` in `historyPage`, `conversationPrototypeMessageStrip` in `conversationPage` (`view/App.view.xml`). `npm run test:ui`: `PASS 4/4`. |
| AC-10 | Manual, open | No automated test (see note on `sampleDataVisible`). |
| AC-11 | Met | `t7-width-1440.png`: Workspace "No run selected / Select a run in History to see its plan and decisions.", Conversation "No conversation selected / Select a run in History to see its conversation."; `frame-run-not-found.png` with the final frame. |
| AC-12 | Manual, open | History `noData` exists (`App.view.xml:26`), "No runs yet" visible in `t7-width-1440.png`, but not shown with `Runs` deleted. |
| AC-13 | Manual, open | |
| AC-14 | Met | OPA (titles in order, `status.done`, state `Success`); service tests `lists the September run above the August run, newest first (F-06 AC-14)`, `gives both seeded runs status COMPLETED with criticality 3, Positive (F-06 AC-14)`. |
| AC-15 | Met | OPA `iShouldSeeTheWorkspaceHeader` (title, 1010, 09/2026, `mode.simulated`, `status.done` + `Success`) and `iShouldSeeTheConversation`; service tests for header and three messages. |
| AC-16 | Met | OPA `switches Workspace and Conversation together to the August run (F-06 AC-16, AC-36)`; one element binding on the splitter shared by both panes (plan task 9). |
| AC-17 | Met | OPA checks `info` = AI notice at positions 1, 2 and '' at 0; formatter tests `aiNoticeText ... (F-06 AC-17)`. T11 wording not confirmed by the MCP servers (note). |
| AC-18 | Met | OPA `selects the run given in the URL (F-06 AC-18, AC-36)`. |
| AC-19 | Met | Service test `answers an unknown run ID with 404 (F-06 AC-19)`; `frame-run-not-found.png`: "The run could not be found. Select a run in History.", no selection, empty states. |
| AC-20 | Manual, open | Task 9 records focus on `workspaceDynamicPageTitle` after selection; keyboard walk-through not done. |
| AC-21 | Met | `change-poller.test.ts` `reads the counter of the selected run 9 to 11 times in 20 seconds (F-06 AC-21)` and siblings (5 tests); local run observation in task 10. |
| AC-22 | Partly, on-screen open | Poller tests (5) plus service tests `raises the changeCounter ... (F-06 AC-22)`, `gives the run at WAITING_FOR_DECISION the criticality 2, Critical (F-06 AC-22)`. Manual REPL check of plan decision 5 open. |
| AC-23 | Partly, on-screen open | Poller tests (5), `lists the new run first, above the September run (F-06 AC-23)`. |
| AC-24 | Partly, on-screen open | Poller tests (9) in `ChangePoller: run selection`. |
| AC-25 | Partly, on-screen open | Poller tests (7) in `failed read (decisions 7 and 10)`. Fix round 1 (N2, plan decision 8): the box offers Retry (emphasised) and Close; one-box guard `isStoppedBoxOpen` unchanged (`controller/App.controller.ts` `showPollingStopped`). Box text, both actions and panes keeping content not yet seen on screen. |
| AC-26 | Partly, on-screen open | Poller tests (7). Retry still calls `poller.retry()` (`showPollingStopped`); on-screen check open. |
| AC-27 | Partly, on-screen open | Poller tests (4). Close (fix round 1) leaves polling stopped: `onClose` calls `retry()` only for Retry. On-screen check of Retry and Close open. |
| AC-28 | Met | `formatter.test.ts` (11 tests tagged AC-28, every code of the table via `test/helpers/status-vocabulary.ts`, including `REVERSED` → "Reversed", `None`, key with text-type comment). |
| AC-29 | Met | Plan greps empty; `App.view.xml:38-40`, `:101-103` bind text/state/icon through `.formatter.runStatus*`. |
| AC-30 | Met | `delivers for %s %s the criticality %i of the formatter state (F-06 AC-30)` over every row of `STATUS_MAPPING`; `returns the September run as COMPLETED with criticality 3`; `answers PATCH of statusCriticality with 4xx`. Equality with the formatter is through the shared helper both suites assert against. |
| AC-31 | Met | Five tests in `workspace-service-frame.test.ts:114-142`. |
| AC-32 | Met | lint:i18n 0 findings; grep above. "Joule" occurs in `db/data/closeworkspace-MappingEntries.csv` (F-02, not part of this diff; outside the app i18n files). |
| AC-33 | Manual, open | No theme or density screenshots yet. |
| AC-34 | Manual, open | Depends on AC-33. |
| AC-35 | Met | Plan "UI elements" table (lines 262-280) names an article per element, Message Box for run-not-found (279) and polling stopped (280); deviation logs unchanged. |
| AC-36 | Met | `FrameJourney.ts` 4 tests; `npm run test:ui` PASS 4/4 (main session, Task 4 follow-up). |
| AC-37 | Open | Commit subjects follow GIT-01 (14 commits above), branch follows GIT-02; `STATUS.md:18` F-06 row is `In progress`, not `Done` (main session's closing step). |

Met 21 of 37; 6 partly (automated evidence, on-screen part open); 9 manual open; 1 open (STATUS row).

### Rules and architecture

- R4/R13: the formatter maps codes to texts, states and icons only (`formatter.ts`); no model call, no figure computed. R7 analogue: poller stop/retry tests (AC-25 to AC-27). No `srv/policy/`, `srv/impact/` or `ModelPort` change in the diff.
- Non-negotiables: no credentials or real data in the diff; `--browser-basic-auth-password mocked` is the mocked-auth placeholder, not a credential.

### Blocking findings

None.

### Notes (non-blocking)

1. `formatter.sampleDataVisible` (`app/workspace/webapp/model/formatter.ts:168-170`, used at `App.view.xml:75-78`) has no Jest test; it carries the decision-6 logic of AC-10, which has no automated evidence. Not in the plan's contract (plan task 9 named an expression binding with `view>/isModeSimulated`). Owner: ui-developer / test-author.
2. Branding: the local launchpad sandbox of `@sap-ux/preview-middleware` shows the SAP logo in the shell bar (all screenshots in `docs/40_screenshots/F-06/`). The app renders none itself; the user should judge whether these screenshots may be shown (non-negotiable 1).
3. T11 (AI notice control and wording) is unconfirmed by the `ui5`/`fiori` MCP servers; fiori-reviewer to confirm.
4. `docs/intent-spec.md` was amended in this branch (07be1be) although the spec says the user applies it; confirm the user approved that commit.
5. The t7 screenshots were taken before task 9; AC-7 needs a re-run on the final frame with a run selected.

## Task 12 manual checks (2026-12-05)

Independent checker, branch `feature/20261205_05_close-workspace-frame` at 8bf2b79, no file changed except screenshots and this section.

Set-up. Server: `npx cds-tsx repl --run .` with stdin piped from a file (plan decision 5, REPL route works with the TS loader). The REPL starts on a random port; its HTTP listener was taken from `process._getActiveHandles()` and re-listened on 4046. Port 4045 was tried first and abandoned: Chrome refuses it as an unsafe port (`net::ERR_UNSAFE_PORT`), which is also why the Chrome extension tabs failed three times. Browser: headless puppeteer (devDependency) in a scratchpad driver, viewport 1440 x 900 unless stated, basic auth `controller`. Launchpad: `http://localhost:4046/vn.fsoft.sap.ai.closeworkspace.workspace/test/flp.html#Shell-home`. Database changes were made in the server process only (in-memory SQLite, `cds.ql` in the REPL); no code, test, spec or config file was changed. Server and browser stopped at the end; `netstat` shows 4045, 4046 and the REPL port free. Screenshots: `docs/40_screenshots/F-06/`.

| AC | Result | Evidence |
|---|---|---|
| AC-4 | Met | `ac04-launchpad-tile.png`: tile "Close Workspace" on "My Home". Tile pressed with the mouse; URL becomes `#CloseWorkspace-display`; `ac04-app-in-launchpad.png`: launchpad shell bar with back button, title "Close Workspace" and user menu "DU"; no app shell bar or title bar. |
| AC-7 | Met | September run selected. `ac07-width-1440-run.png` three panes; `ac07-width-1024-run.png` and `-800-run.png` Workspace + Conversation, 2 paging dots (page 2 = History: `-1024-page-2.png`, `-800-page-2.png`); `-600-run.png` and `-360-run.png` Workspace only, 3 dots (page 2 History, page 3 Conversation: `-600-page-2/3.png`, `-360-page-2/3.png`). Workspace is page 1 at every width. Notices on every paged screen (decision 7): Workspace page shows both strips, History and Conversation pages show the prototype strip (read from the DOM per page: e.g. 360 page 2 `History | Partner concept prototype. Not an SAP product.`). |
| AC-8 | Met (fix round 2) | Workspace `SplitterLayoutData` `minSize` 320 px on `workspaceSplitPane`. Mouse (1440, fresh load each line): panes `[469,469,469]`; History bar right 900 px → `[618,320,470]` (`ac08-fix2-mouse-history-larger.png`); Conversation bar left 900 px → `[470,320,618]` (`ac08-fix2-mouse-conversation-larger.png`); then History bar right 400 px → unchanged `[470,320,618]`, Workspace stays at its minimum (`ac08-fix2-mouse-sides-larger-workspace-min.png`); both bars inward → `[0,1408,0]`, side panes collapse and the Workspace takes the space (`ac08-fix2-mouse-sides-smaller.png`). Keyboard (bar focused): bar 1 ArrowRight x60 → `[618,320,470]`, bar 2 ArrowLeft x60 → `[618,320,470]` (`ac08-fix2-keyboard-workspace-min.png`). No overlap. T7 re-check (visible pane widths, visible paging dots): 1440 `469/469/469`, 0 dots; 1024 `0/504/504`, 2; 1023 `0/503/504`, 2; 800 `0/392/392`, 2; 600 `0/600/0`, 3; 599 `0/599/0`, 3; 360 `0/360/0`, 3 (`ac08-fix2-t7-width-1024.png`, `-600.png`): History pages first, then Conversation, Workspace kept, as in AC-7. Earlier round: the mouse could shrink the Workspace to 0 px. |
| AC-9 | Met | `ac04-app-in-launchpad.png` (no run selected): "Partner concept prototype. Not an SAP product." and "Sample data", Information, no close button; prototype strip also on History and Conversation. |
| AC-10 | Met | REPL: `UPDATE.entity('closeworkspace.Settings').set({value:'LIVE'}).where({code:'MODE'})`; `GET Settings('MODE')` → `"value":"LIVE"`. Reloaded, no run: strips = prototype x3, no "Sample data" (`ac10-mode-live-no-run.png`). September selected: "Sample data" added (`ac10-mode-live-september.png`). MODE reset to `SIMULATED` afterwards. |
| AC-11 | Met | `ac04-app-in-launchpad.png`: Workspace "No run selected / Select a run in History to see its plan and decisions.", Conversation "No conversation selected / Select a run in History to see its conversation." |
| AC-12 | Met | REPL: `DELETE.from('closeworkspace.Runs')` → 3 rows, `count(*)` 0, `GET Runs?$count=true` → 0. `ac12-no-runs.png`: History "No runs yet / Runs appear here once a close is started from the conversation.", Workspace and Conversation empty states of AC-11. |
| AC-13 | Met (fix round 2) | Cause: with `autoExpandSelect` the messages are read in the run's own request (`$expand=messages(...)`, server log of `test:ui`), so the message list fired no `dataRequested`/`dataReceived` and the Conversation was never busy. Fix: the run context's events set the Workspace and the Conversation busy together; the Conversation `noData` is hidden while busy. 3 s delay on every `/odata/` request through puppeteer request interception. Opening `…/runs/<Sept>` (times from the first view render): Workspace busy 0.79 s, Conversation busy 1.02 s (standard 1 s delay), both until 4.80 s, 3 messages at 4.91 s; the Conversation `noData` was never shown (`ac13-fix2-open-september-before-delay.png`, `-busy.png`, `-loaded.png`). August selected by mouse: Conversation and Workspace busy 1.07 s to 3.14 s, then 3 messages; no `noData` at any sample (`ac13-fix2-select-august-before-delay.png`, `-busy.png`, `-loaded.png`). Before the 1 s delay the Conversation shows its title and notice only. Open for a person: during the load the Workspace header still shows the previous run's values (property bindings keep their value until the new one arrives; `ac13-fix2-select-august-busy.png`), and on first open the labels are bare for up to 1 s. |
| AC-19 | Met | `#CloseWorkspace-display&/runs/000000b0-0000-4000-8000-000000000099`: MessageBox "Error / The run could not be found. Select a run in History." with Close; 0 selected items; empty states (`ac19-unknown-run.png`). Escape → URL `#CloseWorkspace-display&/`. |
| AC-20 | Met | Keyboard only from a fresh load: Tab 1-4 shell (back, logo, title, user menu), Tab 5 History item "Close September…", ArrowDown → August, ArrowUp → September, Enter → URL `…/runs/000000b0-0000-4000-8000-000000000002`, focus on the Workspace `DynamicPageTitle` (`ac20-keyboard-after-enter-focus-workspace.png`); Tab → "Collapse Header", Tab → splitter bar, Tab → Conversation item "You: Close September…" (`ac20-keyboard-conversation.png`). `:focus-visible` true at every step (`ac20-keyboard-focus-history.png`). |
| AC-22 | Met (state transition driven in the server process) | `RS.startRun(...)` from `srv/orchestrator/run-start` in the REPL: run `8ef5db0b-…` settled in 0.47 s straight to `WAITING_FOR_DECISION`, too fast to watch the RUNNING phase. So in the same process the run was set to `RUNNING` (changeCounter 30) and selected: header "In progress", `sapMObjStatusInformation` (`ac22-storyline-run-in-progress.png`); then `UPDATE … status 'WAITING_FOR_DECISION', changeCounter 31` at 15:38:01.184Z; header showed "Needs your decision", `sapMObjStatusWarning` (Critical) at 15:38:01.481Z, 0.3 s, no reload (`ac22-needs-your-decision.png`). |
| AC-23 | Met | App open on the seed, no interaction. `startRun` at 15:37:13.809Z; History showed "Close 10/2026 for company code 1010 / Needs your decision" above September at 15:37:22.406Z, 8.6 s (screenshot not saved in time; visible in `ac22-*.png` and `ac33-*.png`). |
| AC-24 | Met (on screen) | Request log: after selecting August, counter reads only for `Runs(…0001)`; after re-selecting September only for `Runs(…0002)`. No run selected, 21 s: 0 counter reads, History `$batch` at 5.9 s and 15.8 s. |
| AC-25 | Met | September selected, counter reads every 2.0 s; listener closed in the REPL (`HS.close(); HS.closeAllConnections()`, `curl` → 000). One failed read, then 22 s with 0 OData requests; one MessageBox "Error / Updates have stopped because the service cannot be reached. Choose Retry to resume them." with Retry (emphasised) and Close; all three panes keep the September content (`ac25-polling-stopped-box.png`). |
| AC-26 | Met | Listener restarted, Retry pressed: counter read at 0.3 s, then every 2.0 s (2.4, 4.4, … 12.4 s), History `$batch` at 10.3 s, box gone (`ac26-retry-after-restart.png`). Counter changed during an outage (REPL `changeCounter` 0 → 1 while stopped): Retry → counter read at 0.3 s plus one pane refresh `$batch` (`GET Runs(…0002)` with `messages` expand in the server log), then reads every 2 s. |
| AC-27 | Met | Service still stopped, Retry pressed: exactly one `GET Runs(…0002)?$select=changeCounter` → `ERR_CONNECTION_REFUSED`; a new box instance (`__error0` → `__error1`), only one visible; 10 s more with 0 requests; panes keep content (`ac27-retry-while-stopped.png`). Close (decision 8): box closes, 20 s with 0 requests, and still 0 in 12 s after the service was back (`ac25-close-leaves-stopped.png`); selecting a run resumes polling (decision 9). |
| AC-33 | Met | `sap-theme` URL parameter honoured: `ac33-sap-horizon-{cozy,compact}.png`, `-dark-`, `-hcb-`, `-hcw-` with the September run selected; panes, both strips, every status ("Done", "Needs your decision") readable with text. Density: `sap-ui-density` had no effect (body stayed `sapUiSizeCompact`, the launchpad picks density from the device); cozy screenshots were taken with touch emulation (body `sapUiSizeCozy`). |
| AC-34 | Met | `ac34-horizon-greyscale.png` (CSS `grayscale(100%)` on the page for viewing only): "Done" and "Needs your decision" identifiable by text and icon shape. |

Observations (not acceptance failures, for the reviewers):

1. Shell bar shows the SAP logo in the local sandbox of `@sap-ux/preview-middleware` (every screenshot). The app renders none itself. Recorded, not fixed (non-negotiable 1, see spec-verifier note 2).
2. Fixed in fix round 2 (N3): a selected run without messages shows "No messages yet / Messages of this run appear here." (`conversation.noMessagesTitle`, `conversation.noMessagesText`); without a run the pane still shows "No conversation selected". Checked with a run `000000b0-…0003` without messages inserted in a `cds-tsx repl --run .` process (listener `cds.app.listen(4046)`): `n3-fix2-run-without-messages.png`, `n3-fix2-no-run.png`. Not on the seed, so not in the OPA5 journey.
3. History status of the selected run lags the header by up to 10 s ("In progress" in History while the header shows "Needs your decision", `ac22-needs-your-decision.png`); consistent with AD-06 cadences.
4. At 360 px the History title wraps inside "1010" ("…company code 10 / 10", `ac07-width-360-page-2.png`).
5. New-run title from F-05 reads "Close 10/2026 for company code 1010" (seed runs say "Close September 2026 …"); F-05 text, outside F-06.
6. The Workspace `DynamicPageHeader` is empty but still collapsible when no run is selected (expand/collapse button, `ac04-app-in-launchpad.png`).
