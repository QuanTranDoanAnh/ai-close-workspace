---
id: F-06
verdict: FAIL
verified-against: feature/20261205_05_close-workspace-frame at a33399d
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
