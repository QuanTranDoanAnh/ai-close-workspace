---
id: F-06
branch: feature/20261205_05_close-workspace-frame
parallel-safe: yes
---

# Plan for F-06

## Approach

F-06 builds the first screen: the freestyle app `app/workspace/` that architecture 5.1 describes. It is served in the local run by a CAP plugin and started from a local launchpad tile. The backend change is small. `WorkspaceService` gets a read-only computed `statusCriticality` next to each status, and a read-only `Settings` projection that holds only `MODE`. Both are pure CDS, so `srv/workspace-service.ts` does not change. On the UI side, the only logic is in two modules under `webapp/model/` that import nothing at runtime: the shared status formatter (UI-07) and the change poller. Jest imports both directly, so AC-28 and the polling criteria (AC-21 to AC-27) are proved with fake timers and no browser. Views and controllers stay thin. The service tests follow `test/workspace-service.test.ts` (`cds.test(ROOT)` once per file, `helpers/odata.ts`), and the AC-22 and AC-23 tests use `startTestRun` from `test/helpers/agent-run.ts` (F-05). The approved UI test tooling runs one OPA5 journey headless against the local run.

Findings that shape the plan (checked in the repository or the registry, not assumed):

- **The theme cannot go in the descriptor.** `tools/lint/check-fiori.mjs` fails FE-05 on any `"theme"` key in `manifest.json` ("The launchpad provides it"). AC-5 reads "default theme `sap_horizon`" from the descriptor. The plan sets `sap_horizon` in the local launchpad configuration in `ui5.yaml` (decision needed 4).
- **Version.** According to `https://ui5.sap.com/versionoverview.json` (read 2026-12-05), the latest long-term maintenance release is 1.148, patch 1.148.13. 1.154 is the newest release but is not LTS. The installed `@sapui5/types` is 1.154.0 (decision needed 3).
- **Lint gates for the app.** `check-fiori` requires: `sap.app.id` = `vn.fsoft.sap.ai.closeworkspace.workspace`, `sap.app.title` as `{{…}}`, `minUI5Version`, libraries from `sap.m`, `sap.f`, `sap.ui.core`, `sap.ui.layout`, `sap.uxap`, cozy and compact set to `true`, an `i18n` model, at least one inbound (semantic object in PascalCase, action in lowerCamelCase), OData V4 data sources, no theme, IDs in lowerCamelCase, and handlers named `.on<Subject><Event>`. `check-files` requires `ui5.yaml`, `tsconfig.json` and `ui5lint.config.mjs` (the last one already exists), TypeScript only under `webapp/` (also under `webapp/test/`), and controllers named after a view, except `BaseController`. `check-i18n` counts a key as used only through a literal `getText('key')`, `{i18n>key}` or `{{key}}`, and reports any other key as unused (I18N-05). AC-32 needs zero findings, so the formatter calls `getText` with literal keys.
- **The formatter must be importable by Jest.** Jest compiles with the root `tsconfig.json` (NodeNext, no UI5 types). `formatter.ts` and `ChangePoller.ts` therefore have no `import` at all. State values are string literals typed as the `sap.ui.core.ValueState` values. Texts come through a structural `TextSource` that `BaseController` implements.
- **An existing test pins the entity sets.** `test/workspace-service.test.ts` (F-02 AC-9, line 65) lists the entity sets of `WorkspaceService`. Adding `Settings` means adding it to that list (task 3).
- **Computed criticality.** A probe compile of the contract below (scratch copy, `npx cds compile --to edmx`) gives `statusCriticality` as `Edm.Int32` with `Core.Computed`. The client cannot write it.
- **No HTTP path starts a run before INT-01.** F-05 left the start as an internal operation. AC-22 and AC-23 therefore get automated evidence from Jest, plus a manual check that calls the F-05 start in the running server process (decision needed 5).
- **The 9.2 amendment (decision 1) is already in `docs/intent-spec.md`** line 293 holds "Reversed | Neutral | Decided proposals that were reversed", committed in 07be1be. Nothing is left for this item.

## Contract change

### `srv/workspace-service.cds` (decisions 2 and 6)

Criticality values follow the OData UI vocabulary `CriticalityType`: Neutral 0, Negative 1, Critical 2, Positive 3, Information 5. There is no `else` branch, so an unknown or empty status gives `null`. The other entities and the four actions stay unchanged.

```cds
using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service WorkspaceService {
  @readonly entity Runs as projection on closeworkspace.Runs {
    *,
    case status
      when 'PLANNING'             then 5
      when 'RUNNING'              then 5
      when 'WAITING_FOR_DECISION' then 2
      when 'COMPLETED'            then 3
      when 'FAILED'               then 1
    end as statusCriticality : Integer
  };
  @readonly entity Messages as projection on closeworkspace.Messages;
  @readonly entity PlanSteps as projection on closeworkspace.PlanSteps {
    *,
    case status
      when 'NOT_STARTED'       then 0
      when 'IN_PROGRESS'       then 5
      when 'NEEDS_DECISION'    then 2
      when 'HANDED_OVER'       then 5
      when 'DONE'              then 3
      when 'REJECTED_RETURNED' then 1
      when 'READY'             then 5
      when 'FAILED'            then 1
    end as statusCriticality : Integer
  };
  @readonly entity AgentActions as projection on closeworkspace.AgentActions {
    *,
    case status
      when 'IN_PROGRESS' then 5
      when 'DONE'        then 3
      when 'FAILED'      then 1
    end as statusCriticality : Integer
  };
  @readonly entity Proposals as projection on closeworkspace.Proposals {
    *,
    case status
      when 'PENDING'  then 2
      when 'APPROVED' then 5
      when 'POSTED'   then 3
      when 'REJECTED' then 1
      when 'REVERSED' then 0
    end as statusCriticality : Integer
  };
  @readonly entity Handoffs as projection on closeworkspace.Handoffs {
    *,
    case status
      when 'OPEN'           then 5
      when 'RESOLVED'       then 3
      when 'NEEDS_DECISION' then 2
    end as statusCriticality : Integer
  };
  @readonly entity ScheduledChecks as projection on closeworkspace.ScheduledChecks;   // statuses wait for INT-13 (decision 1)
  @readonly entity Signals         as projection on closeworkspace.Signals;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity MappingEntries  as projection on closeworkspace.MappingEntries;

  // decision 6: MODE only, read only; every other setting stays invisible to this service
  @readonly entity Settings as projection on closeworkspace.Settings where code = 'MODE';

  // approve, reject, reverse, reopen: unchanged
}
```

There is no change to `db/`, `srv/workspace-service.ts`, `GovernanceService` or `DemoAdminService`. `statusCriticality` is not a db element, so CDS-10 and the labels (CDS-16, SRV-06) do not apply. `WorkspaceService` is not a labelled service. The UI reads:

| Read | Path | Purpose |
|---|---|---|
| History | `/Runs?$select=ID,title,status&$orderby=createdAt desc` | Newest first (decision 3) |
| Run | `/Runs(<ID>)` with `title, companyCode, fiscalPeriod, mode, status` and `messages($orderby=seqNo)` | Header and thread, one context (architecture 5.1) |
| Change counter | `/Runs(<ID>)?$select=changeCounter` | 2-second poll (AD-06) |
| Mode | `/Settings('MODE')` | "Sample data" notice (decision 6) |

### Shared status formatter (`app/workspace/webapp/model/formatter.ts`; FE-12, UI-07)

The file has no `import`, so Jest can import it.

```ts
export type StatusKind = 'RUN' | 'PLAN_STEP' | 'AGENT_ACTION' | 'PROPOSAL' | 'HANDOFF';
export type SemanticState = 'None' | 'Information' | 'Warning' | 'Success' | 'Error';   // sap.ui.core.ValueState values
export interface TextSource { getText(key: string, args?: string[]): string }        // BaseController implements it
export interface StatusPresentation { text: string; state: SemanticState; icon: string } // icon '' = none
export function presentStatus(texts: TextSource, kind: StatusKind, code: string | null | undefined): StatusPresentation | undefined;
//   one table: kind + code -> vocabulary entry; each entry calls texts.getText('<literal key>') (check-i18n sees every key)
export default {
  runStatusText(this: TextSource, code?: string): string;    // used by History and the Workspace header
  runStatusState(this: TextSource, code?: string): SemanticState;
  runStatusIcon(this: TextSource, code?: string): string;
  modeText(this: TextSource, mode?: string): string;         // LIVE, SIMULATED
  senderText(this: TextSource, role?: string): string;       // USER, ASSISTANT
  aiNoticeText(this: TextSource, role?: string): string;     // ASSISTANT only, '' otherwise (intent 9.3, AC-17)
};
```

Vocabulary (from the spec table). State to criticality: None 0, Error 1, Warning 2, Success 3, Information 5. Icons follow the Fiori "Object Status" article. The ui-developer confirms them with the `fiori` MCP server (or records them as unverified).

| Vocabulary text | i18n key | State | Icon |
|---|---|---|---|
| Not started | `status.notStarted` | None | none |
| In progress | `status.inProgress` | Information | `sap-icon://information` |
| Needs your decision | `status.needsDecision` | Warning | `sap-icon://alert` |
| Handed over | `status.handedOver` | Information | `sap-icon://information` |
| Done | `status.done` | Success | `sap-icon://sys-enter-2` |
| Rejected, returned to agent | `status.rejectedReturned` | Error | `sap-icon://error` |
| Ready to run | `status.readyToRun` | Information | `sap-icon://information` |
| Failed | `status.failed` | Error | `sap-icon://error` |
| Approved and posted | `status.approvedAndPosted` | Success | `sap-icon://sys-enter-2` |
| Reversed | `status.reversed` | None | none |

### Change poller (`app/workspace/webapp/model/ChangePoller.ts`; AD-06, decisions 7, 9, 10)

The file has no `import`. It uses the global `setTimeout` and `clearTimeout`, so Jest fake timers drive it.

```ts
export interface PollerPorts {
  readChangeCounter(runId: string): Promise<number>;   // GET Runs(<ID>)?$select=changeCounter, own request, no pane refresh
  refreshRun(): void;                                 // refreshes the one run context (Workspace + Conversation)
  refreshHistory(): Promise<void>;                    // refreshes the History list binding
  showStopped(): void;                                // opens the one message box (the controller owns the box)
}
export default class ChangePoller {
  static readonly COUNTER_INTERVAL_MS = 2000;
  static readonly HISTORY_INTERVAL_MS = 10000;
  constructor(ports: PollerPorts);
  start(): void;                          // History refresh every 10 s; no counter read while no run is selected
  selectRun(runId?: string): void;        // switch: cancels the old run's reads; undefined = no counter reads (AC-24);
                                          // after a stop (decision 9) a selection resumes polling
  retry(): void;                          // one immediate read (counter if a run is selected, else History); success resumes
                                          // both intervals and refreshes the run once if the counter changed (AC-26);
                                          // failure stays stopped and calls showStopped once more (AC-27)
  readonly isStopped: boolean;            // any failed read stops both intervals and calls showStopped exactly once (decision 10)
  destroy(): void;
}
```

The first counter read after `selectRun` sets the baseline and does not refresh. Only a later, different value calls `refreshRun()` once.

### Dependencies (decision 8; each in its own `build(deps)` commit)

| Package | Version | Where | Purpose | Status |
|---|---|---|---|---|
| `cds-plugin-ui5` | `^0.17.5` | root `devDependencies` | Serves `app/workspace` inside `cds watch` | Decision 8 set |
| `ui5-test-runner` | `^6.2.0` | root `devDependencies` | Headless OPA5 runner. Needs Node.js 24.11.1 or later; the local version is 24.19.0, while `engines` says 22.12 or later (dev only) | Decision 8 set |
| `@ui5/cli` | `^4.1.0` | `app/workspace/package.json` `devDependencies` | UI5 tooling the app project runs on (`ui5 serve`, and `ui5 build` in F-08) | Decision 8 set |
| `ui5-tooling-transpile` | `^3.14.1` | `app/workspace/package.json` `devDependencies` | TypeScript transpile task and middleware | Decision 8 set |
| `@sap-ux/preview-middleware` | `^1.2.54` | `app/workspace/package.json` `devDependencies` | Local launchpad page with tile, theme and generated OPA5 page | **Decision needed 1** |
| `puppeteer` | `^26.0.0` | root `devDependencies` | Browser driver for `ui5-test-runner`. Without it the runner installs a driver on demand | **Decision needed 2** |
| `@sapui5/types` | `~1.148.13` (from `^1.154.0`) | root `devDependencies` | Types matching the pinned runtime | **Decision needed 3** |

Layout: UI5 tooling resolves custom tasks and middleware from the app project's own `package.json`. So the app gets `app/workspace/package.json` (`name` `closeworkspace-workspace`, `private`, `devDependencies` as above, no `dependencies`), and the root gets `"workspaces": ["app/workspace"]`. A single `npm install` at the root then installs and hoists everything. This is the layout `cds-plugin-ui5` documents. Task 4 confirms it from the package README in `node_modules`. If the extensions resolve without an app `package.json`, the developer leaves out the app `package.json` and `workspaces` and records why.

The SAPUI5 runtime is not an npm dependency. `ui5.yaml` declares `framework: SAPUI5 1.148.13` with the libraries `sap.m`, `sap.f`, `sap.ui.core`, `sap.ui.layout` and `themelib_sap_horizon`, plus `sap.ushell` (`development: true`, for the local launchpad only). The UI5 tooling fetches them into the user cache.

### npm scripts (root `package.json`)

- `"test:ui"`: starts `cds-tsx watch` (or `serve`) and runs `ui5-test-runner` in URL mode against the generated OPA5 page of the app. Exact flags as in the runner's `--help`, recorded in "Verification".
- `npm test` stays Jest only.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | test-author | Formatter tests. Every code of the status table, per kind, gives the text key, state and icon of the vocabulary table, through a `TextSource` double that echoes the key. Every key exists in `app/workspace/webapp/i18n/i18n.properties` with a text-type comment on the line above. Export the state-to-criticality map from a helper for task 3. Mode, sender and AI notice functions. Fails now because the module does not exist. | `test/app/workspace/formatter.test.ts`, `test/helpers/status-vocabulary.ts` | AC-28, AC-29, AC-17, AC-15 |
| 2 | test-author | Poller tests with Jest fake timers and a port double that records calls: counter cadence, refresh only on change, run switch, no reads without a run, History cadence, stop on the first failed read of either kind, one `showStopped`, retry success and retry failure, close without Retry (decision 9) and selection afterwards. Fails now. | `test/app/workspace/change-poller.test.ts` | AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27 |
| 3 | test-author | Service tests for the contract and the data the frame shows. Criticality for every code of every kind (insert a row per code into the in-memory DB, then read it through OData) equals `stateToCriticality(presentStatus(...).state)`. September run `COMPLETED` gives 3. `PATCH` on `statusCriticality` gives 4xx and `$metadata` shows `Core.Computed`. `Settings('MODE')` gives `SIMULATED`. `PATCH` and `DELETE` give 4xx and the value is unchanged. `Settings('AUTO_POST_LIMIT')` gives 404 and the collection holds only `MODE`. History order and the three September messages. `Runs(<unknown>)` gives 404. A storyline run started with `startTestRun` comes first by `createdAt desc`, its `changeCounter` grows, and at `WAITING_FOR_DECISION` it has criticality 2. Add `Settings` to the entity-set list in the F-02 AC-9 test. Fails now. | `test/workspace-service-frame.test.ts`, `test/workspace-service.test.ts` | AC-2, AC-14, AC-15, AC-16, AC-19, AC-22, AC-23, AC-30, AC-31 |
| 4 | backend-developer | Dependencies, after the user answers decisions 1 to 3. Use `npm install -D <pkg>@<version>`, **one package per `build(deps)` commit**, in the order of the table: root packages at the root, app packages with `-w app/workspace`. Add `workspaces` and the `test:ui` script. Read the `cds-plugin-ui5` README in `node_modules` for the mount path and for its behaviour under `cds.test`. Then run `npm test` and compare the duration with `main`. If the plugin starts a UI5 server in Jest or needs the network there, stop and ask (decision 6). | `package.json`, `package-lock.json` (app `package.json` per decision 1: the ui-developer creates the file in task 6 first, or the backend-developer creates it with name only as part of this task. Same commit series.) | AC-3, AC-36 |
| 5 | backend-developer | Contract: `srv/workspace-service.cds` exactly as in "Contract change". Check with `npx cds compile srv --to edmx` (`Core.Computed` on each `statusCriticality`, entity set `Settings`), `npm run lint:cds`, and `npx jest test/workspace-service-frame.test.ts test/workspace-service.test.ts`. | `srv/workspace-service.cds` | AC-30, AC-31 |
| 6 | ui-developer | App skeleton and **T7 spike first**. `ui5.yaml` (framework SAPUI5 1.148.13; `ui5-tooling-transpile` task and middleware; `fiori-tools-preview` / preview middleware with `flp.intent` `CloseWorkspace-display`, `flp.theme` `sap_horizon`, test `OPA5`). `tsconfig.json` from `tools/lint/templates/app-tsconfig.json` (`APP_NAME` → `workspace`). `manifest.json`: `_version` 2.0.0, ID, `{{appTitle}}`, `minUI5Version` `1.148.13`, libraries `sap.m`, `sap.f`, `sap.ui.core`, `sap.ui.layout`, cozy and compact, `i18n` model, OData V4 `/odata/v4/workspace/`, inbound `CloseWorkspace` / `display` with title `{{appTitle}}`, routing with routes `home` (`""`) and `run` (`runs/{runId}`) and no targets. `Component.ts`, `i18n.properties`, and an `App.view.xml` with one `ResponsiveSplitter` and three `SplitPane`s. History: `requiredParentWidth` 1024, `demandPane` true. Workspace: lowest width (0 if the API allows it, else the smallest value that keeps it), `demandPane` true, and the splitter's `defaultPane`. Conversation: `requiredParentWidth` 600, `demandPane` true. Each pane gets a placeholder `IllustratedMessage`. Confirm AC-7 in the browser at 1440, 1024, 800, 600 and 360 px, and the keyboard resizing of AC-8. **If History does not page first and Conversation second, with the Workspace kept, stop. The user decides the T7 fallback.** Record the served URL of the launchpad page. | `app/workspace/ui5.yaml`, `app/workspace/tsconfig.json`, `app/workspace/package.json`, `app/workspace/webapp/manifest.json`, `app/workspace/webapp/Component.ts`, `app/workspace/webapp/i18n/i18n.properties`, `app/workspace/webapp/view/App.view.xml`, `app/workspace/webapp/controller/App.controller.ts` | AC-4, AC-5, AC-6, AC-7, AC-8 |
| 7 | ui-developer | OPA5 journey (TEST-05), written before task 9 and failing at first. It opens the app on the launchpad intent, checks both notices, checks that History lists the September run above the August run, selects the September run, checks the AC-15 header and the three messages, and the AI notice on the two assistant messages only. It then selects the August run and checks that both panes switch (AC-16). It also loads `#CloseWorkspace-display&/runs/000000b0-0000-4000-8000-000000000002` (AC-18). All in TypeScript. Matchers use control IDs and i18n texts, not literals. | `app/workspace/webapp/test/integration/FrameJourney.ts`, `app/workspace/webapp/test/integration/pages/App.ts` (plus the init file the preview middleware's OPA5 test configuration needs, in TS) | AC-36, AC-9, AC-14, AC-15, AC-16, AC-17, AC-18 |
| 8 | ui-developer | `formatter.ts` and `ChangePoller.ts` exactly as in "Contract change", without imports. Make tasks 1 and 2 green: `npx jest test/app`. | `app/workspace/webapp/model/formatter.ts`, `app/workspace/webapp/model/ChangePoller.ts` | AC-21 to AC-29 |
| 9 | ui-developer | Frame content. **History**: `Page` with title, a `List` (`SingleSelectMaster`) of `ObjectListItem` (title, `firstStatus` `ObjectStatus` with text, state and icon from the formatter), sorted `createdAt desc`, and `noData` an `IllustratedMessage` with a next step. **Selection**: the press handler calls `navTo('run')`. The `run` route binds one element context `/Runs(<ID>)` on the splitter, which the Workspace and the Conversation use relatively. The `home` route unbinds it. Focus goes to the Workspace title after a selection. **Workspace**: `sap.f.DynamicPage` (`preserveHeaderStateOnScroll`) with the title from the run title, and a header that holds the two notices and `ObjectAttribute`s for company code, period and mode (mode through `modeText`) plus an `ObjectStatus` for the run status. When no run is selected, the content is an `IllustratedMessage` ("Select a run in History"). **Notices**: two `MessageStrip`s, `type="Information"`, `showCloseButton="false"`. "Sample data" is visible if `/Settings('MODE')` is `SIMULATED` or the run's `mode` is `SIMULATED` (expression binding, view model `view>/isModeSimulated`). **Conversation**: `Page` with title, and a `List` of `FeedListItem` bound to `messages` ordered by `seqNo`: `sender` through `senderText`, `timestamp` with a `DateTimeOffset` type, `text`, and the AI notice through `aiNoticeText` (T11: confirm with the `ui5`/`fiori` MCP server which control and wording the AI notice guideline names for 1.148. The proposal is the item's `info` text "Created with AI". If the guideline requires a control outside the FE-02 allow-list, stop and ask). `noData` is an `IllustratedMessage`. **Busy**: `busy` on each pane from the binding's `dataRequested` and `dataReceived`, with the standard `busyIndicatorDelay`. **Run not found**: if the `run` route's context read gives 404, show `MessageBox.error` with `run.notFound` ("The run could not be found. Select a run in History."), then `navTo('home', {}, true)`. `BaseController` provides `getText` (the `TextSource`), the router and models (UI-08). All texts are i18n keys with a text-type comment. | `app/workspace/webapp/view/App.view.xml`, `app/workspace/webapp/controller/BaseController.ts`, `app/workspace/webapp/controller/App.controller.ts`, `app/workspace/webapp/i18n/i18n.properties` | AC-9 to AC-20, AC-17, AC-29, AC-32 |
| 10 | ui-developer | Polling wiring. `App.controller.ts` creates the `ChangePoller` with ports. `readChangeCounter` is a separate context binding `/Runs(<ID>)` with `$select: 'changeCounter'`, refreshed and requested per tick, never the pane context. `refreshRun` refreshes the one element binding. `refreshHistory` refreshes the list binding. `showStopped` opens `MessageBox.error(getText('polling.stopped'), { actions: [MessageBox.Action.RETRY], onClose })`, guarded so that only one box is open. Retry calls `poller.retry()`, and close without Retry leaves it stopped (decision 9). The route handlers call `selectRun(runId)` and `selectRun(undefined)`. The poller is destroyed in `onExit`. | `app/workspace/webapp/controller/App.controller.ts`, `app/workspace/webapp/i18n/i18n.properties` | AC-21 to AC-27 |
| 11 | ui-developer | Gates and evidence for the code. Run `npm run lint`, `npm test`, `npm run test:ui`, `git diff main --stat -- tools/lint`, `git diff main -- package.json app/workspace/package.json`, and the greps of "Verification". Fix causes and suppress nothing. Write the evidence to `docs/work/F-06/verification.md`, and confirm `docs/fiori-deviations.md` is unchanged. | `docs/work/F-06/verification.md` | AC-1, AC-2, AC-3, AC-5, AC-29, AC-32, AC-35, AC-36 |
| 12 | main session | Browser checks against the local run (this needs a browser; if none is available, the user does them). Tile and shell bar (AC-4). Widths 1440 to 360 px (AC-7). Splitter by mouse and keyboard (AC-8). `MODE` set to `LIVE` with `cds-tsx repl` / SQL on the running server (AC-10). All `Runs` deleted (AC-12). Responses delayed 3 s with browser throttling (AC-13). Unknown run in the URL (AC-19). Keyboard-only selection (AC-20). Storyline run started through the F-05 `startRun` in the server process (AC-22, AC-23; decision needed 5). Service stopped and restarted (AC-25 to AC-27). Four themes and two densities via the URL parameters `sap-theme` and `sap-ui-density`, with screenshots (AC-33). Greyscale view (AC-34). Screenshots go to `docs/40_screenshots/F-06/`. Evidence goes to `verification.md`. Then `fiori-reviewer` and `spec-verifier`. | `docs/40_screenshots/F-06/*`, `docs/work/F-06/verification.md` | AC-4, AC-7, AC-8, AC-10, AC-11, AC-12, AC-13, AC-19, AC-20, AC-22, AC-23, AC-25, AC-26, AC-27, AC-33, AC-34 |
| 13 | main session | Confirm the 9.2 row "Reversed" is committed (decision 1; it is already in `docs/intent-spec.md`). Set the F-06 row in `STATUS.md` to `Done`. Check `git log main..HEAD --format=%s` and the branch name. | `docs/work/STATUS.md` | AC-37 |

Every criterion from AC-1 to AC-37 is covered by at least one task. AC-35 is also met by the "UI elements" table below.

Owners: test-author 3 tasks (1 to 3), backend-developer 2 (4, 5), ui-developer 6 (6 to 11), main session 2 (12, 13).

Order and parallel work:

1. Tasks 1 to 3 run first, in parallel.
2. Task 4 runs once the user has answered decisions 1 to 3. Without the tooling the ui-developer cannot serve the app.
3. Then task 5 (backend) and tasks 6 → 7 → 8 → 9 → 10 (UI) **in parallel**. They share no file. The contract above is complete. The UI uses `Settings('MODE')` and the status codes, both defined here, and no UI task needs output of task 5 to compile. Task 9 shows the "Sample data" strip from `MODE` only after task 5 has landed. Until then the strip follows the run's mode alone.
4. Then 11, 12 and 13.

Suggested commits:

- `test(workspace): add failing tests for the f-06 frame` (tasks 1 to 3)
- `build(deps): add cds-plugin-ui5`, `build(deps): add ui5-test-runner`, `build(deps): add puppeteer`, `build(deps): pin @sapui5/types to 1.148`, `build(deps): add @ui5/cli to the workspace app`, `build(deps): add ui5-tooling-transpile`, `build(deps): add preview middleware`. One package each (AC-3). The `workspaces` entry and `test:ui` script go with the first commit that needs them.
- `feat(srv): expose status criticality and the mode setting`
- `feat(workspace): add the three-pane frame on the launchpad`
- `feat(workspace): add status formatter and change polling`
- `docs(docs): record f-06 verification`

## Tests to write first

Every test name carries `(F-06 AC-n[, Rn])`. The formatter maps codes only and calculates nothing (R4, R13). The poller test names the R7 analogue (AC-25).

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-28 | `test/app/workspace/formatter.test.ts` | For each row of the spec's status table (5 run, 8 plan-step, 3 agent-action, 5 proposal and 3 handoff codes): `presentStatus` gives the vocabulary text key, the state and the icon of the vocabulary table. Proposal `REVERSED` gives `status.reversed`, `None`, no icon. Proposal `APPROVED` gives `status.inProgress`. Run `PLANNING` and `RUNNING` give `status.inProgress`. An unknown code gives `undefined`. |
| AC-28, I18N-02 | same | Every key the formatter can return is defined once in `app/workspace/webapp/i18n/i18n.properties`, with a `#X…`/`#Y…` comment on the line above. The English texts equal the 9.2 wording exactly. |
| AC-29 | same | `runStatusState` returns only `None`, `Information`, `Warning`, `Success` or `Error`. With AC-14, AC-15 and AC-22 in the view, those are bound through `runStatusText`, `runStatusState` and `runStatusIcon` (checked by the grep in "Verification"). |
| AC-15, AC-17 | same | `modeText('SIMULATED')` is "Simulated". `aiNoticeText('ASSISTANT')` is the AI notice key. `aiNoticeText('USER')` and `aiNoticeText('SIGNAL')` are `''`. `senderText` covers `USER` and `ASSISTANT`. |
| AC-21 | `test/app/workspace/change-poller.test.ts` | Run selected, the counter is constant, 20 s pass: 10 counter reads (9 to 11 allowed), 0 `refreshRun`. |
| AC-22 | same | The counter changes between ticks: `refreshRun` is called once, at most 2,000 ms after the change. |
| AC-23 | same | `refreshHistory` is called every 10,000 ms. 12 s after a start the list has been refreshed at least once. |
| AC-24 | same | After `selectRun('B')`, no read for `A`. After `selectRun(undefined)`, 30 s give 0 counter reads and 3 History refreshes. |
| AC-25, R7 | same | The counter read rejects: `showStopped` is called once, and 20 more seconds give 0 counter reads and 0 History refreshes. A rejected History refresh gives the same (decision 10). |
| AC-26 | same | After AC-25, the reads succeed again and the counter differs: `retry()` reads at once, calls `refreshRun` once, and then reads every 2 s and refreshes History every 10 s. |
| AC-27, R7 | same | After AC-25, the read still fails: `retry()` makes exactly one read and `showStopped` is called once more (2 in total, never 2 without a retry in between). No further read follows. |
| Decision 9 | same | Stopped and no retry: still 0 reads after 20 s. `selectRun('A')` resumes the counter and History reads. |
| AC-30 | `test/workspace-service-frame.test.ts` | Per kind and code: insert a row (run, plan step, agent action, proposal, handoff) with that status into the in-memory DB, then read it via `/odata/v4/workspace/<Entity>(<ID>)?$select=status,statusCriticality` as `controller`. The value equals `stateToCriticality(presentStatus(...).state)`. The September run returns `COMPLETED` and 3. `$metadata` has `Core.Computed` on every `statusCriticality`. `PATCH` on Runs gives 4xx and the row is unchanged. |
| AC-31 | same | `GET Settings('MODE')` gives `value` `SIMULATED`. `PATCH` and `DELETE` give 4xx and the value is unchanged in the DB. `GET Settings('AUTO_POST_LIMIT')` gives 404. `GET Settings` gives exactly one row. |
| AC-14 | same | `Runs?$orderby=createdAt desc` gives the September and then the August run, both `COMPLETED`, criticality 3. |
| AC-15, AC-16 | same | `Runs(<Sept>)?$expand=messages($orderby=seqNo)` gives title, 1010, `09/2026`, `SIMULATED`, `COMPLETED`, and the three texts in order with roles USER, ASSISTANT, ASSISTANT. August gives `08/2026` and its first message. |
| AC-19 | same | `Runs(000000b0-0000-4000-8000-000000000099)` gives 404. |
| AC-22, AC-23 | same | `startTestRun` (storyline replay): the new run is first in `createdAt desc`. Its `changeCounter` after `settled` is greater than at the start. At `WAITING_FOR_DECISION` its `statusCriticality` is 2. |
| AC-2, AC-31 | `test/workspace-service.test.ts` | The F-02 AC-9 entity-set list gains `Settings`. Nothing else changes. |
| AC-36 | `app/workspace/webapp/test/integration/FrameJourney.ts` (OPA5, task 7) | The journey of task 7. |

Conventions: the service tests follow `test/workspace-service.test.ts` (`cds.test(path.join(__dirname, '..'))`, user `controller` with an empty password, `helpers/odata.ts`). Inserted rows are deleted in `afterEach`, or each test uses fresh IDs. The poller tests use `jest.useFakeTimers()` and `advanceTimersByTimeAsync`, and need no CAP. No test calls a live system or model (TEST-04).

## UI elements (UI work only)

Guideline articles are from the SAP Fiori Design Guidelines for web, at the version matching SAPUI5 1.148. The ui-developer confirms each article name and its rules with the `fiori` MCP server, or marks it unverified in `verification.md`.

| Element | SAP Fiori guideline article | Standard control |
|---|---|---|
| Launchpad tile "Close Workspace" | Launchpad Tile (SAP Fiori launchpad, tiles) | Tile from `sap.app.crossNavigation.inbounds` on the local launchpad page |
| Shell bar with title and user menu | Shell Bar | Provided by the launchpad. The app renders none. |
| Three-pane frame and paging | Responsive Splitter | `sap.ui.layout.ResponsiveSplitter`, `PaneContainer`, `SplitPane` (`requiredParentWidth`, `demandPane`, `defaultPane`) |
| History pane container and title | Responsive Splitter (pane content), Bar | `sap.m.Page` (`title`) |
| History run list | List (List Overview), Object List Item | `sap.m.List` `mode="SingleSelectMaster"`, `sap.m.ObjectListItem` |
| Status in History and header | Object Status, Semantic Colors (UI Element States) | `sap.m.ObjectStatus` (`text`, `state`, `icon` from the formatter) |
| Workspace pane | Dynamic Page Layout | `sap.f.DynamicPage`, `DynamicPageTitle`, `DynamicPageHeader` |
| Header fields: company code, period, mode | Object Display Components (Object Attribute) | `sap.m.ObjectAttribute` |
| Notices "Partner concept prototype. Not an SAP product." and "Sample data" | Message Strip | `sap.m.MessageStrip` `type="Information"`, `showCloseButton="false"` |
| Conversation pane container and title | Responsive Splitter (pane content), Bar | `sap.m.Page` (`title`) |
| Conversation thread (read-only) | Feed List Item | `sap.m.List` of `sap.m.FeedListItem` |
| AI notice on assistant messages | AI Notice (best practices, global patterns, AI notice base concept) | `FeedListItem` `info` text (T11; to be confirmed for 1.148, see task 9) |
| Message time | Formatting Dates (Date Formats) | `sap.ui.model.odata.type.DateTimeOffset` |
| Empty panes and empty History | Illustrated Message | `sap.m.IllustratedMessage` (as `noData` or pane content), with a next-step description |
| Loading panes | Busy Indicator (Busy State) | `busy` and `busyIndicatorDelay` of the pane `Page`/`DynamicPage` |
| Run not found from the URL | Message Box | `sap.m.MessageBox.error`, action OK |
| Polling stopped, with Retry (decisions 7, 9, 10) | Message Box | `sap.m.MessageBox.error`, actions `[MessageBox.Action.RETRY]`, close by Escape or the close action |
| Keyboard operation and focus after selection | Keyboard Interaction, Accessibility in SAP Fiori | Standard control keyboard handling, focus on `DynamicPageTitle` heading |
| All texts | UI Text Guidelines | `i18n.properties` with text-type comments |

Proposed texts (app `i18n.properties`; FD-13; the fiori-reviewer checks the wording):

- `#XTIT` `appTitle`: "Close Workspace". `appDescription`.
- `#XTIT` `history.title`: "History". `conversation.title`: "Conversation".
- `#XMSG` `notice.prototype`: "Partner concept prototype. Not an SAP product.". `notice.sampleData`: "Sample data".
- `#XFLD` `run.companyCode`, `run.fiscalPeriod`, `run.mode`, `run.status`.
- `#XFLD` `mode.simulated`, `mode.live`. The 10 `status.*` keys.
- `#XFLD` `sender.user`, `sender.assistant`. `#XFLD` `aiNotice.text`.
- `#XTIT`/`#YMSG` empty states: `workspace.emptyTitle`/`workspace.emptyText` ("Select a run in History to see its plan and decisions."), `conversation.emptyTitle`/`conversation.emptyText`, `history.emptyTitle`/`history.emptyText` ("Runs appear here once a close is started from the conversation.").
- `#YMSG` `run.notFound`. `#YMSG` `polling.stopped`: "Updates have stopped because the service cannot be reached. Choose Retry to resume them."

No text contains "SAP" except `notice.prototype`. No text contains "Joule" (AC-32).

## Decisions needed

Decisions 1 to 10 of the spec are taken. These are new:

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | Extra dependency for the local launchpad page (decision 5). Not in the set of decision 8. | (a) `@sap-ux/preview-middleware` `^1.2.54` (SAP's open-source Fiori tools middleware). It gives a virtual launchpad page with the tile from the manifest inbound, theme `sap_horizon`, and a generated OPA5 test page, so there is no hand-written HTML or inline script (FE-03, FE-10). Its dependency tree is large (`@sap-ux/*`, `@sap/bas-sdk`). (b) No extra package. A hand-written sandbox page `webapp/test/flp.html` with a TS init module bootstrapping `sap.ushell` sandbox, plus hand-written OPA5 test pages. That means more files and HTML in the repository, and the classic sandbox API may be deprecated for 1.148 (unverified). **Recommendation: (a).** | (a), user 2026-12-05: `@sap-ux/preview-middleware` added. |
| 2 | Extra dependency for the headless browser. `ui5-test-runner` installs `puppeteer` on demand when it is missing (README), which would bypass the approved list (AC-3). | (a) `puppeteer` `^26.0.0` as a root devDependency. It downloads Chrome for Testing at install time. (b) Replace `ui5-test-runner` with `karma` `^6.4.4` + `karma-ui5` `^4.1.0` + `karma-chrome-launcher` `^3.2.0`, which use the installed Chrome (3 packages; Karma is deprecated upstream). (c) Allow the on-demand install (not recommended). **Recommendation: (a).** | (a), user 2026-12-05: `puppeteer` as devDependency. |
| 3 | SAPUI5 version and types. FE-01 requires the latest LTS, which is 1.148 (1.148.13), while the installed types are 1.154. | (a) Pin runtime 1.148.13 (`ui5.yaml`, `minUI5Version`) and change `@sapui5/types` to `~1.148.13` in its own `build(deps)` commit. The standards (section 13) name 1.154 as the version the kit was tested with, and `lint:types` is re-run. (b) Pin 1.148.13 and keep types 1.154: APIs newer than 1.148 would compile and then fail at runtime. (c) Pin 1.154: newest, not LTS (FE-01 deviation). **Recommendation: (a).** | (a), user 2026-12-05: pin 1.148.13 and `@sapui5/types` ~1.148.13 in its own commit. |
| 4 | AC-5 says the descriptor declares "default theme `sap_horizon`". The lint kit (FE-05 in `check-fiori.mjs`) forbids a theme in `manifest.json`. | (a) The theme `sap_horizon` is set by the launchpad (the `flp.theme` of the local launchpad in `ui5.yaml`; Work Zone in F-08), and the descriptor carries none. AC-5's theme evidence is `ui5.yaml`. The main session adds a one-line clarification to AC-5. (b) Change the lint kit (not recommended). **Recommendation: (a).** | (a), user 2026-12-05: theme in the launchpad configuration; AC-5 clarified in spec. |
| 5 | AC-22 and AC-23 need a storyline run started while the app runs. There is no HTTP start until INT-01, and the local database is in memory, so another process cannot write to it. | (a) Automated evidence only: the poller tests (AC-22, AC-23 timing) plus the service test (the new run is first, its counter changes, criticality 2 at `WAITING_FOR_DECISION`). (b) (a) plus a manual check: start the server with `cds-tsx repl --run .` (unverified for the TS loader) and call `startRun` from `srv/orchestrator/run-start` in the same process while the browser watches. No new code. (c) A development-only trigger action (new code, not in the spec). **Recommendation: (b), falling back to (a) if the REPL route does not work.** | (b), user 2026-12-05: automated tests plus a manual REPL check; tests only if the REPL check does not work. |
| 6 | Only if task 4 finds it: `cds-plugin-ui5` starts a UI5 server in every `cds.test` (slow, or network for the UI5 libraries). | (a) Turn the plugin off for the test profile through its documented configuration switch in `package.json` `cds`. (b) If the only switch is an environment variable, set it in a Jest setup file (`test/helpers/`, a change to the `jest` block of `package.json`). (c) Accept the slower tests. **Recommendation: (a) if it exists, else (b).** | (a), user 2026-12-05; else (b). |

Decisions taken in fix round 1 (findings N1 and N2 of `fiori-review.md`):

| # | Decision | Options | Answer |
|---|---|---|---|
| 7 | Notices placement (N1, intent 11, AC-9): both strips were in the collapsible `DynamicPageHeader`, and the History and Conversation pages showed none. | Keep in the header; move to the DynamicPage content; add the prototype notice to History and Conversation. | User 2026-12-05: move both strips to the top of the Workspace content (not collapsible), and add the prototype notice (`notice.prototype`) at the top of the History and Conversation pages. `MessageStrip` type Information, no close button. |
| 8 | Close action on the polling-stopped box (N2, decision 9). | Retry only (Escape to dismiss); Retry plus Close. | User 2026-12-05: actions Retry (emphasised) and Close; Close leaves polling stopped; one open box at a time. |

No deviation entry is planned (`docs/fiori-deviations.md` stays empty, AC-35). If the T7 check in task 6 fails, or the T11 check in task 9 points outside the allow-list, the work stops for the user.

## Verification

Commands that prove the work (task 11 fills in the exact output):

- `npx jest test/app test/workspace-service-frame.test.ts test/workspace-service.test.ts`
- `npm test`
- `npm run lint` (nine steps, including `lint:fiori`, `lint:ui5`, `lint:i18n` over `app/workspace`)
- `npm run test:ui` (OPA5 journey, headless, local run; AC-36)
- `npx cds compile srv --to edmx` (look for `Core.Computed` on `statusCriticality`, and the `Settings` entity set)
- `git diff main --stat -- tools/lint` (prints nothing; AC-1)
- `git diff main -- package.json app/workspace/package.json` and `git log main..HEAD --format=%s` (one `build(deps)` commit per package of the approved list; AC-3)
- `git grep -n -E "(state|valueState|highlight)=\"(Success|Error|Warning|Information|None|Indication[0-9]*)\"" -- app/workspace/webapp` (prints nothing; AC-29)
- `git grep -n -E "'(Success|Error|Warning|Information|None)'|ValueState\." -- app/workspace/webapp ':!app/workspace/webapp/model/formatter.ts' ':!app/workspace/webapp/test'` (prints nothing; AC-29. `MessageStrip type="Information"` and `MessageBox.error` are message types, not status states, and are not matched by these patterns.)
- `git grep -n -i -E "sap|joule" -- app/workspace/webapp/i18n` (only `notice.prototype` contains "SAP"; AC-32)
- `git grep -n -E "FlexibleColumnLayout|ToolPage|SimpleForm|core:HTML" -- app/workspace` (prints nothing; AC-6)
- `git diff main -- docs/fiori-deviations.md` (prints nothing; AC-35)
- Served URL of the local launchpad (recorded in task 6), for example `http://localhost:4004/<mount>/test/flp.html#CloseWorkspace-display`.

## Tests written

Written by test-author on 2026-12-05 (tasks 1 to 3). Run: `npx jest test/app test/workspace-service-frame.test.ts test/workspace-service.test.ts`. Result before implementation: 4 suites failed; 39 tests failed, 22 passed, 61 counted (the two `test/app` suites do not compile, so their 128 tests are not counted).

| File | Tests | Criteria | Current result |
|---|---|---|---|
| `test/helpers/status-vocabulary.ts` | helper | AC-28, AC-30 | Plain data: the 10 vocabulary entries (key, 9.2 text, state, icon), the 24-row status mapping of the spec, `ENTITY_OF_KIND`, `stateToCriticality` (None 0, Error 1, Warning 2, Success 3, Information 5). Imports neither the app nor CAP. |
| `test/app/workspace/formatter.test.ts` | 90 | AC-28, AC-29, AC-15, AC-17 | Fails: suite does not compile, TS2307 `Cannot find module '../../../app/workspace/webapp/model/formatter'`. Type-checked clean against the plan's signatures in a scratch copy. |
| `test/app/workspace/change-poller.test.ts` | 38 | AC-21 to AC-27, decisions 9 and 10 | Fails: suite does not compile, TS2307 `Cannot find module '../../../app/workspace/webapp/model/ChangePoller'`. All 38 passed against a throwaway reference implementation of the plan's contract in the scratchpad (not in the repository). |
| `test/workspace-service-frame.test.ts` | 46 | AC-14, AC-15, AC-16, AC-17, AC-19, AC-22, AC-23, AC-30, AC-31 | 38 fail: 400 `Property "statusCriticality" does not exist`, 404 `Invalid resource path "WorkspaceService.Settings"`, missing `Core.Computed`. 8 pass already (existing data and contract, see below). |
| `test/workspace-service.test.ts` | 1 changed | AC-2, AC-31 | Fails: entity set `Settings` missing from `$metadata`. Name gained `F-06 AC-31`. |

Formatter (`formatter.test.ts`):

- `maps $kind $code to $key, state $state, icon $icon (F-06 AC-28, R13)`: 24 rows, every code of the spec table, through an echoing `TextSource`.
- `maps proposal REVERSED to "Reversed" in the None state without an icon`, `maps proposal APPROVED to "In progress"`, `maps run PLANNING and RUNNING both to "In progress"`, `gives undefined for an unknown code (R13)`, `... for an empty code`, `... for a code of another kind: scheduled-check ACTIVE`, `returns the text the text source gives for the key, not a literal (I18N-02)`: AC-28.
- `defines %s exactly once in the app i18n file`, `puts a text-type comment above %s`, `gives %s the 9.2 wording "%s"`: 10 keys each, AC-28, I18N-02.
- `runStatusText / runStatusState / runStatusIcon gives %s ...` (5 run codes each) and `runStatusState returns only None, Information, Warning, Success or Error`: AC-29, AC-15.
- `modeText gives SIMULATED the key mode.simulated`, `modeText gives LIVE the key mode.live`, `defines mode.simulated as "Simulated" with a text-type comment`, `senderText gives USER / ASSISTANT ...`: AC-15.
- `aiNoticeText gives an ASSISTANT message the AI notice key aiNotice.text`, `... a USER message no AI notice`, `... a SIGNAL message no AI notice`: AC-17.
- `defines %s once with a text-type comment and a non-empty text` for `mode.simulated`, `mode.live`, `sender.user`, `sender.assistant`, `aiNotice.text`: AC-15, AC-17.

Poller (`change-poller.test.ts`, Jest fake timers, recording port double):

- AC-21: `reads the counter every 2,000 ms and refreshes History every 10,000 ms` (constants), `reads the counter of the selected run 9 to 11 times in 20 seconds`, `reads only the selected run`, `does not refresh the panes while the counter stays the same for 20 seconds`, `takes the first read after a selection as baseline without refreshing`.
- AC-22: `refreshes the run once within 2,000 ms of a counter change`, `refreshes only once per change while the new value stays`, `refreshes again on a second change`.
- AC-23: `refreshes History at least once within 12 seconds of the start`, `refreshes History 3 times in 30 seconds with a run selected`, `never refreshes the run pane because of the History refresh`.
- AC-24: `makes no counter read for the old run after a switch`, `reads the counter of the new run after a switch`, `does not refresh the new run because its counter differs from the old run`, `makes no counter read in 30 seconds after the selection is removed`, `keeps refreshing History 3 times in 30 seconds after the selection is removed`, `makes no counter read while no run was ever selected`, `makes no read at all after destroy`.
- AC-25, R7: `shows the stopped message exactly once after a failed counter read`, `reports that it is stopped ...`, `sends no counter read and no History refresh in the 20 seconds after a failed read`, `does not show the message a second time while stopped`, `keeps the pane content: no run refresh after a failed read`, `stops all polling and shows the message once after a failed History refresh` (decision 10).
- AC-26: `reads the counter at once on retry`, `refreshes the run once on retry when the counter changed during the outage`, `does not refresh the run on retry when the counter did not change`, `continues the counter reads every 2,000 ms after a successful retry`, `continues the History refresh every 10,000 ms after a successful retry`, `is no longer stopped after a successful retry`, `refreshes History at once on retry when no run is selected`.
- AC-27, R7: `makes exactly one read on retry and no further read afterwards`, `shows the stopped message once more, two in total`, `stays stopped and sends no History refresh`, `keeps the pane content: no run refresh after a failed retry`.
- Decision 9: `stays stopped with no read for 20 seconds (AC-25)`, `resumes the counter reads when a run is selected afterwards (AC-24)`, `resumes the History refresh when a run is selected afterwards (AC-24)`.

Service (`workspace-service-frame.test.ts`, `cds.test`, user `controller`):

- AC-30: `delivers for %s %s the criticality %i of the formatter state` (24 rows, one inserted row per code, deleted after each test), `returns the September run as COMPLETED with criticality 3, Positive`, `marks statusCriticality of %s as Core.Computed in $metadata` (5 entities), `answers PATCH of statusCriticality with 4xx and keeps the criticality 3`.
- AC-31: `returns MODE with value SIMULATED`, `answers PATCH on MODE with a 4xx other than 404 and keeps the value`, `answers DELETE on MODE ...`, `answers AUTO_POST_LIMIT with 404 while MODE is readable`, `lists exactly one setting, MODE`.
- AC-14: `lists the September run above the August run, newest first` (passes already), `gives both seeded runs status COMPLETED with criticality 3, Positive`.
- AC-15, AC-17: `returns the September header: title, 1010, 09/2026, SIMULATED, COMPLETED` (passes already), `returns the three September messages in order with roles USER, ASSISTANT, ASSISTANT` (passes already).
- AC-16: `returns the August header with period 08/2026`, `returns the first August message` (both pass already).
- AC-19: `answers an unknown run ID with 404` (passes already).
- AC-22, AC-23 (storyline replay through the F-05 `startRun`): `lists the new run first, above the September run` (passes already), `raises the changeCounter of the run while its agents work` (passes already), `gives the run at WAITING_FOR_DECISION the criticality 2, Critical`.

The 8 tests that pass now pin data and behaviour the frame reads but this item does not change (seed, order, 404, counter); they guard against regressions by tasks 5 and 9.

Notes for the implementers:

- The service criticality test compares against the vocabulary in `test/helpers/status-vocabulary.ts`, not against `presentStatus` directly, so the service suite does not depend on the UI module. The formatter suite asserts the same vocabulary, so service criticality equals the formatter state by transitivity (AC-30).
- The poller tests assume, as the plan states, no History refresh at `start()` itself (first one after 10,000 ms), and that `retry()` with a run selected reads only the counter at once and restarts the History interval from the retry.
- Manual (task 12): AC-29 grep, and the on-screen parts of AC-14, AC-15, AC-17, AC-22, AC-23 to AC-27 (message box, panes keep content).
