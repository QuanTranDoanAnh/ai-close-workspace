---
id: F-06
verdict: PASS
verified-against: feature/20261205_05_close-workspace-frame at 140ef19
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

## Spec verification (spec-verifier, 2026-12-05, re-verification after fix rounds 1 and 2)

Verified against `feature/20261205_05_close-workspace-frame` at 140ef19, `git diff main...HEAD` (changes since the first verification at 3de7876: e600270, 8bf2b79, 111f111, 140ef19). Commands run by the verifier in this session.

### Gates

- `npm run lint`: exit 0; `pass` for es, format, types, cds, files, fiori, i18n, btp, ui5; `check-cds-model`, `check-files`, `check-fiori`, `check-i18n`, `check-btp` each `0 error(s), 0 warning(s)`; ui5 linter `Success! No findings detected.`
- `npm test`: `Test Suites: 39 passed, 39 total`, `Tests: 874 passed, 874 total`, `Time: 57.458 s`.
- `npx jest test/app`: `Test Suites: 2 passed, 2 total`, `Tests: 137 passed, 137 total` (9 new AC-10 cases).
- `npm run test:ui` (run by the verifier): `PASS 4/4 http://localhost:4044/vn.fsoft.sap.ai.closeworkspace.workspace/test/opaTests.qunit.html`, `Tests completed: passed=4 failed=0 tests=4`, exit 0.
- `git diff main...HEAD --stat -- tools/lint docs/deviations.md docs/fiori-deviations.md`: empty.
- Suppressions added (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `ui5lint-disable`, `prettier-ignore`) in code of `git diff main...HEAD`: none (the only match is the text of this file).
- AC-29: `git grep -nE '(state|type)="(Success|Error|Warning|None|Indication)'` in `app/workspace/webapp/view` and `controller`: no output. `type="Information"` occurs only on the four `MessageStrip`s (message type, excluded by the plan).
- AC-32: `grep -niE "sap\b|joule" app/workspace/webapp/i18n/*.properties`: one line, `88:notice.prototype=Partner concept prototype. Not an SAP product.`
- Working tree: `docs/work/F-06/fiori-review.md` modified, uncommitted (not by the verifier).

### Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | Lint above; `tools/lint` diff empty; no suppression added. |
| AC-2 | Met | `npm test` 39/39, 874/874. New tests `with setting MODE %s and run mode %s, sampleDataVisible returns %s (F-06 AC-10)` (`test/app/workspace/formatter.test.ts:181-195`) and the renamed OPA test carry `(F-06 AC-n)`. F-02 test change as recorded before (contract change, not bent). |
| AC-3 | Met | Unchanged since 3de7876: no `package.json` change in the fix rounds; seven packages, one `build(deps)` commit each. |
| AC-4 | Met | Task 12: tile pressed, `ac04-launchpad-tile.png`, `ac04-app-in-launchpad.png` (launchpad shell bar, title, user menu, no app shell). |
| AC-5 | Met | lint:fiori, lint:ui5 zero findings; descriptor facts as before (no descriptor change in the fix rounds). |
| AC-6 | Met | One `ResponsiveSplitter`, three `SplitPane`s (`view/App.view.xml`); AC-6 grep empty; `ac07-width-1440-run.png`. |
| AC-7 | Met | Task 12 with the September run: `ac07-width-{1440,1024,800,600,360}-run.png` and page screenshots; re-check after the `minSize` fix (`ac08-fix2-t7-width-1024.png`, `-600.png`): History pages first, then Conversation, Workspace kept. |
| AC-8 | Met | `App.view.xml:58` `SplitterLayoutData minSize="320"` on the Workspace; Task 12 mouse and keyboard measurements `[618,320,470]`, `[470,320,618]`, `[0,1408,0]`, screenshots `ac08-fix2-*.png`; no overlap. |
| AC-9 | Met | OPA `shows the notices on every page and lists the seeded runs newest first (F-06 AC-9, AC-14, AC-36)` (`FrameJourney.ts:17-24`) checks text, `showCloseButton` false and container of `historyPrototypeMessageStrip` (`App.view.xml:15`), `prototypeMessageStrip` and `sampleDataMessageStrip` in `workspaceContentVBox` (`:101`, DynamicPage content), `conversationPrototypeMessageStrip` (`:136`); test:ui PASS 4/4; `ac04-app-in-launchpad.png`. |
| AC-10 | Met | Jest `... sampleDataVisible returns %s (F-06 AC-10)`, 9 cases incl. `LIVE`/none → false, `LIVE`/`SIMULATED` → true (`formatter.ts:168-170`); Task 12 with `MODE` = `LIVE`: `ac10-mode-live-no-run.png`, `ac10-mode-live-september.png`. |
| AC-11 | Met | `ac04-app-in-launchpad.png`, `n3-fix2-no-run.png` (after 140ef19 the no-run texts are still used: `App.view.xml:157-158` picks `conversation.emptyTitle/Text` when `hasRun` is false). |
| AC-12 | Met | Task 12: all `Runs` deleted, `ac12-no-runs.png`. |
| AC-13 | Met | 140ef19: `setRunBusy` sets Workspace and Conversation busy together (`controller/App.controller.ts` `setRunBusy`, called in `selectRun` and `dataRequested`); Conversation `noData` hidden while busy (`App.view.xml:159`). Task 12 with 3 s delay: both panes busy until data, no `noData` at any sample (`ac13-fix2-*.png`). |
| AC-14 | Met | OPA (order, `status.done`, `Success`); service tests `lists the September run above the August run, newest first (F-06 AC-14)` and criticality test. |
| AC-15 | Met | OPA `shows the September header and its thread ... (F-06 AC-15, AC-17, AC-36)`; service tests. |
| AC-16 | Met | OPA `switches Workspace and Conversation together to the August run (F-06 AC-16, AC-36)`; one element binding on the splitter. |
| AC-17 | Met | OPA checks `info` on positions 1 and 2, '' on 0; formatter tests `aiNoticeText ... (F-06 AC-17)`. |
| AC-18 | Met | OPA `selects the run given in the URL (F-06 AC-18, AC-36)`. |
| AC-19 | Met | Service test `answers an unknown run ID with 404 (F-06 AC-19)`; `ac19-unknown-run.png`. |
| AC-20 | Met | Task 12 keyboard walk-through, `ac20-keyboard-*.png`, focus on `workspaceDynamicPageTitle` after Enter. |
| AC-21 | Met | `change-poller.test.ts` `reads the counter of the selected run 9 to 11 times in 20 seconds (F-06 AC-21)` and siblings. |
| AC-22 | Met | Poller and service tests (as before); Task 12 REPL route (plan decision 5 b): "Needs your decision" Critical 0.3 s after the change, `ac22-needs-your-decision.png`. |
| AC-23 | Met | Poller tests, `lists the new run first, above the September run (F-06 AC-23)`; Task 12: new run on top after 8.6 s (no dedicated screenshot; visible in `ac22-*.png`). |
| AC-24 | Met | Poller tests in `ChangePoller: run selection`; Task 12 request log. |
| AC-25 | Met | Poller tests `failed read (decisions 7 and 10)`; `App.controller.ts:186-187` Retry (emphasised) plus Close (plan decision 8, user 2026-12-05); Task 12 `ac25-polling-stopped-box.png`: one box, text as required, panes keep content, 22 s without requests. |
| AC-26 | Met | Poller tests; Task 12 `ac26-retry-after-restart.png` (read at 0.3 s, then every 2 s; History at 10.3 s; one pane refresh when the counter changed). |
| AC-27 | Met | Poller tests; Task 12 `ac27-retry-while-stopped.png`: one read, fails, one box visible, panes keep content. |
| AC-28 | Met | `formatter.test.ts` tests tagged AC-28 over every code, incl. `REVERSED` → "Reversed", `None`. |
| AC-29 | Met | Grep above empty; status text/state/icon bound through `.formatter.runStatus*`. |
| AC-30 | Met | `delivers for %s %s the criticality %i of the formatter state (F-06 AC-30)`; September run COMPLETED/3; PATCH of `statusCriticality` 4xx. |
| AC-31 | Met | Five tests in `test/workspace-service-frame.test.ts:114-142`. |
| AC-32 | Met | lint:i18n zero findings (new keys `conversation.noMessagesTitle/Text` carry `#XTIT`/`#YMSG`); grep above. |
| AC-33 | Met | `ac33-sap-horizon{,-dark,-hcb,-hcw}-{cozy,compact}.png` with the September run. |
| AC-34 | Met | `ac34-horizon-greyscale.png`. |
| AC-35 | Met | Plan "UI elements" names an article per element incl. the message box; fix-round decisions 7, 8 change placement and actions, not elements; deviation logs unchanged. |
| AC-36 | Met | `FrameJourney.ts` 4 tests; `npm run test:ui` PASS 4/4 (verifier run above). |
| AC-37 | Pending on close | Commit subjects follow GIT-01 (18 commits), branch follows GIT-02; `STATUS.md:18` F-06 row `In progress`; set to `Done` by the main session after both reviewers pass. Not a finding. |

Met 36 of 37; AC-37 pending on close.

### Rules and architecture

- R4/R13: the formatter maps codes to texts, states, icons and a boolean (`sampleDataVisible`); no model call, no figure, account, document number or date originated. No `srv/policy/`, `srv/impact/` or `ModelPort` change.
- R7 analogue: AC-25 to AC-27 tests and on-screen checks.
- Non-negotiables: no credentials or real data in the diff; `--browser-basic-auth-password mocked` is a mocked-auth placeholder.
- Scope of the fix rounds: changes stay in the plan's files (`App.view.xml`, `App.controller.ts`, `i18n.properties`, journey, formatter test) and follow plan decisions 7 and 8 and fix-round findings N3/AC-8/AC-13; no test changed to fit the implementation (the OPA notice test was tightened, not relaxed).

### Blocking findings

None.

### Notes (non-blocking)

1. `docs/intent-spec.md` was amended in this branch (07be1be) although the spec says the user applies the 9.2 amendment; the user still has to confirm that commit.
2. Branding: the local launchpad sandbox of `@sap-ux/preview-middleware` shows its shell logo in every screenshot in `docs/40_screenshots/F-06/`; the app renders none itself. The user judges whether these screenshots may be shown (non-negotiable 1).
3. Spec rule row FD-08 says "Retry is the only action of the message box"; the box now also offers Close by the user's fix-round decision 8 (plan). The spec text was not updated; consistent with decision 9 of the spec.
4. AC-23 has no saved screenshot of the new run arriving (timestamped observation only).
5. `docs/work/F-06/fiori-review.md` has an uncommitted change in the working tree.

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
