---
id: F-10
branch: feature/20261206_01_genai-hub-adapter
parallel-safe: no
---

# Plan for F-10

## Approach

F-10 adds a second implementation of the F-05 `ModelPort` (architecture 5.4, AD-15). It lives in `srv/adapters/model/`, the only folder that may import the AI SDK (SRV-10). Agents, tools, the agent loop and `model-calls.ts` keep their behaviour (F-05 decision 3). The 15-second cancel, the prompt-hash log, the usage count, schema validation of tool inputs (R4) and the number check (R13) already sit in `srv/orchestrator/model-calls.ts` and `agent-loop.ts`, so the live path gets them unchanged. The pattern is the F-03 bank adapter: an adapter that reaches a remote service, configuration from `cds.env.requires`, tests against a local HTTP stand-in on 127.0.0.1 (`test/helpers/http-stand-in.ts`), here pointed at by a destination object passed to the SDK client. F-10 also adds a recording procedure: a `ModelPort` decorator in the orchestrator that wraps the live adapter, keeps every call and checks the storyline outcome; it writes stored responses only when that outcome holds. Performing it against a real hub is F-11.

Amendment 2026-12-06 (spec re-drafted after tasks 1 to 9 were built). The live recording, the T3 spike and AC-17, AC-25, AC-26 move to F-11. F-10 adds a **local mock model service** in its own process, built like the F-03 mock bank (`mock-bank/main.ts`, `server.ts`, data loaded once at start, `node:http`, `cds.log`, `--port`, npm script). It answers the completion API exactly as the existing stand-in (`test/helpers/hub-stand-in.ts`) speaks it, so the live adapter reaches it through the same destination seam the tests use (`new OrchestrationModelAdapter(config, { url })`: the SDK fetches no token). A separate CDS profile `mock-model` points the hub configuration at the mock and sets `SCRIPTED` = `false` at server start; plain `cds watch` stays scripted (Q12). Tasks 1 to 9 stay as built; new work is tasks 13 to 20.

Findings that shape the plan (checked in the repository):

- **Run start refuses everything but `true`.** (Tasks 1 to 9, done.) `run-start.ts` now accepts `true`/`false` and refuses other values with `setting.scriptedInvalid`; the F-05 AC-33 test was changed as decision 2 says.
- **Token counts.** (Done.) Replay returns the stored counts; the F-05 hand-written entries add 0.
- **The prompt hash is exported** from `model-calls.ts` (task 7, done); the recorder sits in `srv/orchestrator/`.
- **No credential field may appear in code (AC-4).** The adapter never builds a destination from credentials. The mock needs none: the destination `{ url }` makes the SDK send the request without a token fetch, which the stand-in tests already prove (`test/adapters/model/orchestration-adapter.test.ts`).
- **The lint kit covers `mock-bank/` by name only.** `tools/lint/run.mjs` line 16 (ESLint targets), `tools/lint/check-files.mjs` lines 20 and 56 (FILE-04, FILE-02), `tools/lint/run-tsc.mjs` line 16, and the commit scopes in `tools/lint/standards.config.mjs` line 236 list `mock-bank`; `eslint.config.mjs` line 107 (`standards/srv`, which forbids the AI SDK and `process.env`) and `tsconfig.json` `include` do the same. A new top-level `mock-model/` folder would not be linted, type-checked or SDK-guarded without changing `tools/lint/`, which AC-1 forbids. See decision 6.
- **No phrasing in steps 1 and 2.** `storyline-responses.json` holds 6 tool selections (closing advisor calls 1 and 2, accruals calls 1 to 4) and no phrasing. The mock therefore serves no phrasing; a request without tools gets the "no reply" error (AC-33). This meets the spec's "phrasing with placeholders only" trivially.
- **No service operation starts a run yet.** `srv/workspace-service.cds` has only proposal actions; `startRun` is reached from the REPL (F-06 verification, `npx cds-tsx repl --run .`). AC-34 says `npx cds watch` and "a run is started". See decision 10.
- **The SDK network failure text is not plain language.** A refused connection maps to `model.callFailed` with argument `network` ("The model call failed (network)"). AC-32 asks for an entry saying the model service could not be reached, so a new key is needed (contract below).
- **The response epoch in the stand-in (`created: 1793440800`) is a date in disguise.** The mock uses `created: 0` so its replies hold no date (AC-29).
- **No lint rule forbids skipped tests** (`eslint.config.mjs` has no Jest plugin; `no-warning-comments` only warns on `todo`/`fixme`). Skipping is possible but hides tests (decision 7).

## Contract change

### CDS model and service definitions

None. No entity, element, enum value or action changes. `ModelUsageStats` is used as it is. The `Settings` seed is unchanged (`SCRIPTED` = `"true"`).

### `ModelPort` (`srv/ports/model.port.ts`)

Unchanged (header comment updated in task 1).

### `package.json` (tasks 1 and 13)

- `dependencies`: `"@sap-ai-sdk/orchestration": "^2.19.1"` (task 1, done). No other dependency; the mock uses `node:http`, `@sap/cds` (for `cds.log`) and `zod`, which are present.
- `cds.requires.generativeAiHub` (base, done): `{ "vcap": { "label": "aicore" }, "resourceGroup": "default" }`.
- New profile `mock-model` (task 13). No credentials, no binding:

```json
"[mock-model]": {
  "requires": {
    "generativeAiHub": {
      "mockServiceUrl": "http://localhost:4006",
      "deploymentId": "mock-deployment",
      "modelName": "mock-model"
    }
  },
  "closeworkspace": { "scripted": "false" }
}
```

  Placed at the level of `cds` (next to `requires`), so CAP merges it over the base entry only when the profile is active. The developer confirms with the `cds` MCP server that `cds watch --profile mock-model` keeps the `development` profile (mocked users `controller`, `viewer`); if it does not, the script names `--profile development,mock-model`.
- `scripts` (task 13):
  - `"mock-model": "tsx mock-model/main.ts"` (port 4006, `--port <n>` as `npm run bank`).
  - `"watch:mock-model": "cds-tsx watch --profile mock-model"`.
  - `lint:es` and `lint:es:fix`: add `mock-model` to the folder list (decision 6 a).
  - `record:storyline` (done) unchanged.

### Lint kit and root configuration for `mock-model/` (task 13, only with decision 6 a)

Additive, one folder name each, no rule weakened:

| File | Change |
|---|---|
| `tools/lint/run.mjs` line 16 | `targets` gains `'mock-model'` |
| `tools/lint/check-files.mjs` lines 20 and 56 | `'mock-model'` beside `'mock-bank'` (FILE-04, FILE-02) |
| `tools/lint/run-tsc.mjs` line 16 | `'mock-model'` in the folder list |
| `tools/lint/standards.config.mjs` `commit.scopes` | `'mock-model'` |
| `eslint.config.mjs` `standards/srv` `files` | `'**/mock-model/**/*.ts'` (AI SDK forbidden, no `process.env`, explicit boundary types) |
| `tsconfig.json` `include` | `"mock-model"` |

`CLAUDE.md` repository map: one line `mock-model/  small local stand-in for the model completion API` (the main session, with the user's approval).

### Hub configuration (`srv/orchestrator/hub-config.ts`, task 16; AC-15 amended, AC-28, AC-32)

`hubConfiguration()` reads `cds.env.requires.generativeAiHub`:

| `credentials` (binding) | `mockServiceUrl` | `deploymentId`, `modelName` | Result |
|---|---|---|---|
| any | non-empty | both set | `{ ok: true, config, destination: { url: mockServiceUrl } }`: the mock is used even when a binding is present (local profile only) |
| present | missing | both set | `{ ok: true, config }` (SDK reads the binding, as built) |
| missing | missing | any | `{ ok: false, missing }` with `binding generativeAiHub or mockServiceUrl` |
| any | any | one missing | `{ ok: false, missing }` naming `deploymentId` and/or `modelName` |

Type: `HubConfiguration = { ok: true; config: OrchestrationConfig; destination?: { url: string } } | { ok: false; missing: string[] }`. Only presence is checked; the URL is not probed (AC-32: the run starts, step 1 fails). Credential fields are never read.

### Binding (`srv/adapters/model/index.ts`, `run-start.ts`, `record-storyline.ts`, `storyline-recording.ts`, task 16)

- `defaultModelAdapters(hub?: { config: OrchestrationConfig; destination?: { url: string } }): ModelAdapters`; the live factory is `() => new OrchestrationModelAdapter(hub.config, hub.destination)`.
- `run-start.ts` `modelPortOf` passes `{ config, destination }`; `record-storyline.ts` builds the adapter with `hub.destination` too; `storyline-recording.ts` reads `hub.config.modelName` as before. `bindModelPort` unchanged.

### `SCRIPTED` in the `mock-model` profile (task 18; Q12, decision 9)

- `srv/orchestrator/scripted-override.ts`: `applyScriptedOverride(): Promise<void>`. Reads `cds.env.closeworkspace?.scripted` (through a narrowed `unknown`). Absent: does nothing. `"true"` or `"false"`: one `UPDATE closeworkspace.Settings set value = <it> where code = 'SCRIPTED'` and one `cds.log('orchestrator').info` line naming the profile value. Anything else: throws, so the server does not start with an invalid override.
- `srv/server.ts`: `cds.on('served', applyScriptedOverride)` (the developer confirms with the `cds` MCP server that CAP loads `srv/server.ts` under `cds-tsx` and awaits a returned promise of `served`).
- The seed stays `"true"`; without the profile nothing changes (plain `cds watch`, tests, BTP). The development database is in-memory, so the write ends with the process.

### Live adapter failure text (`orchestration.adapter.ts`, task 16; AC-32)

| Hub answer | Adapter result |
|---|---|
| No HTTP answer and an axios error in the cause chain (refused connection, DNS, reset) | reject `{ text: { key: 'model.serviceUnreachable', args: [] } }` (was `model.callFailed` `network`) |

All other rows of the F-10 failure table are unchanged. Text (`srv/_i18n/i18n.properties`, task 13):

| Key | Change |
|---|---|
| `model.serviceUnreachable` | new `#YMSG`: The model service could not be reached, so the step stopped (R7). Check that the model service is running and start the run again. |

### Mock model service (`mock-model/`, tasks 13 and 17; AC-28 to AC-31, AC-33, AC-34)

Own process, `127.0.0.1`, no authentication, no database, no SDK import (AC-3, enforced by ESLint under decision 6 a). Files: `mock-model/main.ts` (entry, `--port`, default 4006, one start log line), `mock-model/server.ts` (HTTP), `mock-model/model-replies.ts` (load, validate, select), `mock-model/model-data.json` (consumers and token counts).

API surface (the subset of the completion API that `test/helpers/hub-stand-in.ts` speaks):

| Request | Answer |
|---|---|
| `POST /v2/inference/deployments/<id>/v2/completion`, `<id>` = `[A-Za-z0-9-]+`, header `ai-resource-group` ignored, JSON body `{ config: { modules: { prompt_templating: { prompt: { tools? }, model: { name } }, filtering } }, messages_history? }` with a key it has a reply for | 200 `{ request_id, intermediate_results: { llm: result }, final_result: result }`, `result = { id: "chatcmpl-<request_id>", object: "chat.completion", created: 0, model: <requested model name>, choices: [{ index: 0, message: { role: "assistant", content, tool_calls? }, finish_reason }], usage: { prompt_tokens, completion_tokens, total_tokens } }`. Tool selection: `content: ""`, `tool_calls[n] = { id: "call_<consumer>_<step>_<call>_<n>", type: "function", function: { name, arguments: JSON.stringify(input) } }`, `finish_reason: "tool_calls"`. Final result: `content: "Done."`, `finish_reason: "stop"`. `request_id = "mock-<consumer>-<step>-<call>"`. |
| Other path | 404 error body |
| Other method on the path | 405, header `Allow: POST` |
| Body not JSON, or without `config.modules.prompt_templating` | 400 error body (message: not a valid completion request) |
| No tools (phrasing), tools of an unknown consumer (for example `INTERCOMPANY`), or a call number without a reply | 404 error body (message: no reply for this request) |

Error body: `{ "error": { "request_id": "mock-error", "code": <status>, "message": "<plain English>", "location": "Mock model service" } }`. The location never contains "input filter", so the adapter maps it to `model.callFailed <status>` (AC-33).

Key of a request (stateless, so the same request always gets the same reply, AC-31):

- Consumer: the set of offered tool names equals the tool set of one consumer in `model-data.json`; step = that consumer's `stepSeqNo`.
- Call number: 1 + the number of assistant messages with `tool_calls` in `messages_history` and `prompt.template` together (closing advisor call 2 carries 1; accruals call 4 carries 3).

Reply content: **read from `srv/adapters/model/storyline-responses.json`** (decision 11 a): the `selection` of the entry with the same consumer, step and call; `TOOL_CALLS` become tool calls, `FINAL` the final result. The path is resolved from `__dirname` as the mock bank resolves `db/data/sim-BankLines.csv`; the file is read, not imported. Token counts come from `model-data.json`:

```json
{
  "note": "Synthetic data of the local mock model service. Token counts are invented and are not real model usage.",
  "consumers": {
    "CLOSING_ADVISOR": { "stepSeqNo": 1, "tools": ["listClosingTasks"] },
    "ACCRUALS": { "stepSeqNo": 2, "tools": ["listUninvoicedReceipts", "buildAccrualEntry", "requestPosting"] }
  },
  "tokens": [
    { "consumer": "CLOSING_ADVISOR", "stepSeqNo": 1, "callNo": 1, "inputTokens": 640, "outputTokens": 18 },
    { "consumer": "CLOSING_ADVISOR", "stepSeqNo": 1, "callNo": 2, "inputTokens": 910, "outputTokens": 6 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 1, "inputTokens": 820, "outputTokens": 22 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 2, "inputTokens": 1480, "outputTokens": 196 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 3, "inputTokens": 2950, "outputTokens": 240 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 4, "inputTokens": 3610, "outputTokens": 9 }
  ]
}
```

Expected `ModelUsageStats` of a mock run (AC-30, AC-34): `CLOSING_ADVISOR` 2 calls, 1,550 input, 24 output; `ACCRUALS` 4 calls, 8,860 input, 467 output.

Start-up validation (`zod`): every stored entry of the configured consumers has exactly one token entry and the reverse; token counts are integers greater than 0; otherwise `startMockModel` rejects and `main.ts` logs the cause and sets exit code 1 (as the mock bank). Consequence for F-11: when recorded responses change the keys, `model-data.json` follows.

Exports of `mock-model/server.ts`:

```ts
export interface MockModelOptions { port: number; responsesFile?: string; dataFile?: string }
export interface MockModelAnswer { key: string; status: number; body: unknown }   // key "CONSUMER/step/call" or "" for an error
export interface MockModel { url: string; answers: readonly MockModelAnswer[]; close(): Promise<void> }
export function startMockModel(options: MockModelOptions): Promise<MockModel>;
```

`answers` only records what was sent (tests read it for AC-28 to AC-30); it never influences a reply. Logging: one `cds.log('mock-model').info` line per request with method, path, status and key; never a body.

Not running (AC-32, R7): the SDK gets a refused connection, the adapter rejects with `model.serviceUnreachable`, `model-calls.ts` ends step 1 `FAILED` at once; no retry, no fallback.

## Tasks

Tasks 1 to 9 are built (working tree, uncommitted) and pass lint and tests except the tests moved to F-11 (task 14). Tasks 10 and 11 move to F-11; task 12 is replaced by task 20.

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | backend-developer | Done. Contract: pinned dependency, `generativeAiHub` requires entry, `record:storyline` script, lock file, text keys. | `package.json`, `package-lock.json`, `srv/_i18n/i18n.properties` | AC-3, AC-4 |
| 2 | test-author | Done. Hub stand-in helper. | `test/helpers/hub-stand-in.ts` | AC-5 to AC-14, AC-22 to AC-24 |
| 3 | test-author | Done. Failing tests of the first plan; F-05 test changes of AC-2. | see "Tests written" | AC-2, AC-5 to AC-24 |
| 4 | backend-developer | Done. Stored-response schema with both forms; replay returns stored tokens (Q10). | `srv/adapters/model/replay.adapter.ts` | AC-20, AC-21 |
| 5 | backend-developer | Done. Live adapter. | `srv/adapters/model/orchestration.adapter.ts` | AC-5, AC-6, AC-8 to AC-14, AC-24 |
| 6 | backend-developer | Done. Binding, `hubConfiguration()`, `SCRIPTED` validation. | `srv/adapters/model/index.ts`, `srv/orchestrator/hub-config.ts`, `srv/orchestrator/run-start.ts` | AC-5, AC-15, AC-16 |
| 7 | backend-developer | Done. Exported prompt-hash computations. | `srv/orchestrator/model-calls.ts` | AC-23, AC-24 |
| 8 | backend-developer | Done. Recording procedure (outcome check, recorder, command line entry). | `srv/orchestrator/storyline-outcome.ts`, `srv/orchestrator/storyline-recording.ts`, `srv/orchestrator/record-storyline.ts` | AC-22, AC-23, AC-35 |
| 9 | backend-developer | Done. Procedure document. | `docs/work/F-10/recording-procedure.md` | AC-35 |
| 10 | user | Moved to F-11 (live spike and recording runs). | – | (F-11) |
| 11 | backend-developer | Moved to F-11 (T3 spike result). | – | (F-11) |
| 12 | spec-verifier | Replaced by task 20. | – | – |
| 13 | backend-developer | Contract for the mock: `[mock-model]` profile, scripts `mock-model` and `watch:mock-model`, `mock-model` in `lint:es`/`lint:es:fix`; text key `model.serviceUnreachable`; the lint kit and root configuration lines of decision 6 a; `mock-model/model-data.json` exactly as in the contract. Check with `npx cds env requires.generativeAiHub --profile mock-model` (shows the mock URL, no credentials) and `npm run lint`. | `package.json`, `srv/_i18n/i18n.properties`, `tools/lint/run.mjs`, `tools/lint/check-files.mjs`, `tools/lint/run-tsc.mjs`, `tools/lint/standards.config.mjs`, `eslint.config.mjs`, `tsconfig.json`, `mock-model/model-data.json` | AC-1 (amended), AC-3, AC-4, AC-30, AC-34 |
| 14 | test-author | Change existing tests to the amended spec (decision 7 a): remove the four `(F-10 AC-17)` tests in `replay-adapter.test.ts` (lines 122, 126, 135, 141) and restore the F-05 test `marks every stored response as a hand-written placeholder to be replaced in F-10 (F-05 AC-11)` from `main` unchanged; remove `counts input and output tokens greater than 0 ... (F-10 AC-20)` in `storyline-run.test.ts` (line 227; the line-215 test keeps AC-20 with sums 0); relabel `storyline-recording.test.ts` line 135 to `(F-10 AC-23, AC-35)`, lines 227 and 232 to `(F-10 AC-35)`, line 165 to `(F-10 AC-23)`; change `orchestration-adapter.test.ts` line 269 to expect `model.serviceUnreachable` with name `... as the model service being unreachable (F-10 AC-8, AC-32, R7)`. Copy the removed test bodies verbatim into "Handed over to F-11" below. | `test/adapters/model/replay-adapter.test.ts`, `test/orchestrator/storyline-run.test.ts`, `test/orchestrator/storyline-recording.test.ts`, `test/adapters/model/orchestration-adapter.test.ts`, `docs/work/F-10/plan.md` (section "Handed over to F-11" only) | AC-2, AC-20, AC-32, AC-35 |
| 15 | test-author | Write the failing tests for AC-15 (amended), AC-28 to AC-34, AC-36 and the `SCRIPTED` override, per "Tests to write first (amendment)". Every test that uses the mock starts it with `startMockModel({ port: 0 })` and closes it in `afterAll`. | `test/mock-model/server.test.ts`, `test/orchestrator/mock-model-run.test.ts`, `test/orchestrator/scripted-override.test.ts`, `test/orchestrator/run-start.test.ts` | AC-15, AC-28 to AC-34, AC-36 |
| 16 | backend-developer | Mock address in the hub configuration and the binding, as in the contract; adapter maps an unreachable service to `model.serviceUnreachable`; `record-storyline.ts` passes the destination. | `srv/orchestrator/hub-config.ts`, `srv/adapters/model/index.ts`, `srv/orchestrator/run-start.ts`, `srv/orchestrator/record-storyline.ts`, `srv/adapters/model/orchestration.adapter.ts` | AC-15, AC-28, AC-32 |
| 17 | backend-developer | Mock model service: load and validate stored responses and `model-data.json` at start, key a request, build the answer and error bodies, `node:http` server on 127.0.0.1, entry with `--port`, logging. No import from `srv/` or `test/`, no SDK. | `mock-model/model-replies.ts`, `mock-model/server.ts`, `mock-model/main.ts` | AC-3, AC-28 to AC-31, AC-33, AC-34 |
| 18 | backend-developer | `SCRIPTED` override of the `mock-model` profile at server start. | `srv/orchestrator/scripted-override.ts`, `srv/server.ts` | AC-34 (Q12) |
| 19 | backend-developer | Local run without credentials (AC-34, route of decision 10): terminal 1 `npm run mock-model`; terminal 2 `npx cds-tsx repl --run . --profile mock-model` (or `npm run watch:mock-model` plus the REPL route of F-06); in the REPL read `Settings('SCRIPTED')` (`false`), call `startRun` from `srv/orchestrator/run-start` for 1010, 10/2026, the goal text, user `controller` (1010, 1710), await `settled`, read step statuses, posted documents, the proposal, `postingsAuto`, `blockersNow`, run status and `ModelUsageStats`; stop the mock and start a second run (step 1 `FAILED`, AC-32 by hand); read the mock log for SAP, Joule, e-mail, credential. Record commands and output in `verification.md`. Update `recording-procedure.md`: performed in F-11, report paths `docs/work/F-11/spike/`, and a dry run against the mock under the `mock-model` profile. | `docs/work/F-10/verification.md`, `docs/work/F-10/recording-procedure.md` | AC-34, AC-35 |
| 20 | spec-verifier | Verification: commands below; AC-17, AC-25, AC-26 recorded as "moved to F-11"; F-10 row `Done`, F-11 row `Not started` depending on F-10. | `docs/work/F-10/verification.md`, `docs/work/STATUS.md` | AC-1 to AC-4, AC-27, AC-36, all others by evidence |

Order: 13 first (contract and lint coverage, so the new folder is linted from its first file). Then 14 and 15 (tests; 15 red). Then 16, 17 and 18 in parallel (no shared file). Then 19, then 20. Commits per coherent step, for example `test(orchestrator): move recording-dependent tests to f-11`, `feat(mock-model): serve the storyline model replies locally` (scope per decision 6), `feat(orchestrator): point the live adapter at the mock model service`. No UI task.

## Tests to write first

Every test name ends with `(F-10 AC-n)` and the rule ID where one applies (TEST-03). No test reaches a live hub (TEST-04).

### First plan (written, tasks 2 and 3)

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-5 | `test/orchestrator/live-run.test.ts` | `SCRIPTED` = `false`, live adapter on the stand-in fed with the stored responses, replay = `throwingModel()`: storyline outcome; replay has 0 calls. |
| AC-6, R8 | `test/adapters/model/orchestration-adapter.test.ts` | Deployment in the path, model, `temperature` 0, both filters, accruals tool names with JSON schemas and `strict: true`; phrasing request holds names, not values. |
| AC-7 | `test/orchestrator/live-run.test.ts` | Usage = calls × 1,200 / × 85 (`ACCRUALS` 4, 4,800, 340). |
| AC-8 to AC-12, R4, R7 | `test/orchestrator/live-failures.test.ts` | HTTP 500, 15-second timeout, output filter, malformed JSON, figures in `requestPosting`: step `FAILED`, plain entry, no trace event for the call, not counted, nothing posted, no retry, no fallback. |
| AC-13, R4, R13 | `test/adapters/model/orchestration-adapter.test.ts` | Placeholders filled; 48,300.00 rejected; no value sent. |
| AC-14, R8 | `test/orchestrator/live-run.test.ts` | No snapshot, e-mail, run ID, UUID, `2026-10-31T`, idempotency key; only seed owner names. |
| AC-15, AC-16 | `test/orchestrator/run-start.test.ts` | Refusal without hub configuration naming the missing parts, nothing written; `SCRIPTED` = `true` never calls the live factory. |
| AC-18, R4 | `test/adapters/model/replay-adapter.test.ts` | `selection`/`phrasing` content free of figures, accounts, company codes, dates; tool inputs only material documents `5000002001` to `5000002008`. |
| AC-19 to AC-21 | `test/orchestrator/storyline-run.test.ts`, `replay-adapter.test.ts` | Replay outcome within 15 s, R1 at the limit and above; usage = stored sums (0 with the F-05 entries); stored tokens also with a differing hash (Q10); replay miss not counted. |
| AC-22, AC-23, AC-35 | `test/orchestrator/storyline-recording.test.ts`, `storyline-outcome.test.ts` | Failed recording leaves the file byte-identical; successful recording writes exactly the calls made with tokens, hash and marker; spike run reports one entry per call and leaves the file unchanged. |
| AC-24 | `test/orchestrator/live-run.test.ts` | One hash log entry per live call; no credential, token or full prompt in the log. |

### Amendment (task 15)

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-15 | `test/orchestrator/run-start.test.ts` | Existing three refusals still pass; the missing-binding name now reads `binding generativeAiHub or mockServiceUrl` (the existing assertion on `generativeAiHub` still matches). New: `mockServiceUrl`, `deploymentId`, `modelName` set and no `credentials`: the start is accepted (no 400) and the live factory receives the destination `{ url: mockServiceUrl }` (via `defaultModelAdapters`; the test points `mockServiceUrl` at a started mock and awaits `settled`). |
| AC-28, R1 | `test/orchestrator/mock-model-run.test.ts` | Mock on port 0; `configureHub({ credentials: undefined, mockServiceUrl: mock.url })`; `SCRIPTED` = `false`; no `modelAdapters` option, so the default adapters and the hub configuration path are exercised; spies on `ReplayModelAdapter.prototype.selectTools` and `.phrase` show 0 calls. Storyline outcome (step statuses, `0100000001` to `0100000007` by `AGENT_ACCR_01`, 48,200.00 `OVER_LIMIT` anomaly proposal, `postingsAuto` 7, `blockersNow` 6, `WAITING_FOR_DECISION`); `mock.answers` has 6 entries, all status 200, keys `CLOSING_ADVISOR/1/1`, `/1/2`, `ACCRUALS/2/1` to `/2/4`; accruals keys ≤ 8. |
| AC-29, R4, R13 | `test/orchestrator/mock-model-run.test.ts` | The `stringsOf` of every `mock.answers[].body` holds none of the eight amounts, `51000000`, `21900000`, `1010`, `1710`, no `\d{4}-\d{2}-\d{2}` and no epoch other than `0`; for each tool call input, every `materialDocument` value occurs in a tool message of the request that produced it (the test keeps the requests through a log spy or by re-sending the recorded request body); no phrasing reply was served. |
| AC-30, R13 | `test/orchestrator/mock-model-run.test.ts` | `ModelUsageStats`: `CLOSING_ADVISOR` 2 / 1,550 / 24, `ACCRUALS` 4 / 8,860 / 467, equal to the sums of `usage` in `mock.answers` per consumer, each > 0. |
| AC-31 | `test/orchestrator/mock-model-run.test.ts`, `test/mock-model/server.test.ts` | Run, close mock, redeploy the seed to the in-memory database (as `deployInMemory` in `record-storyline.ts`), start a second mock, run again: both `mock.answers` lists are deep-equal in order and both runs give `0100000001` to `0100000007` and the same proposal. Server level: the same request body sent twice, and to two instances, gives byte-identical bodies. |
| AC-32, R7 | `test/orchestrator/mock-model-run.test.ts` | `mockServiceUrl` = `http://127.0.0.1:<port>` of a server the test opened and closed: the start is accepted; step 1 `FAILED` within 15 s with the `model.serviceUnreachable` text; no trace event for the call; no usage row; replay spy 0 calls; no journal line; run `FAILED`. |
| AC-33, R7 | `test/mock-model/server.test.ts` | Request with the intercompany tools: 404, JSON error body with a message, no `final_result`; request without tools: 404; body `not json`: 400; body `{}`: 400; `GET` on the path: 405 with `Allow: POST`; other path: 404. Through the live adapter: the 404 answer rejects with `model.callFailed` `404`. |
| AC-34, R8 | `test/mock-model/server.test.ts` | Every answer body of a full storyline sequence, `model-data.json` and every captured `mock-model` log line contain no match of `/\bsap\b\|joule\|@\|password\|secret/i` (as the mock bank test). Start-up: a data file missing one token entry makes `startMockModel` reject. |
| Q12 (AC-34) | `test/orchestrator/scripted-override.test.ts` | `cds.env.closeworkspace` absent: `Settings('SCRIPTED')` stays `true`; `scripted` = `false`: becomes `false`; `maybe`: rejects and the setting stays `true`. |
| AC-36 | `test/mock-model/server.test.ts` | Every URL the tests use is `127.0.0.1`/`localhost` (checked by the verifier with the grep of AC-36; no extra test). |

### Handed over to F-11

Filled by task 14 with the exact bodies of the removed tests: the four `(F-10 AC-17)` tests of `test/adapters/model/replay-adapter.test.ts` and `counts input and output tokens greater than 0 for CLOSING_ADVISOR and ACCRUALS (F-10 AC-20)` of `test/orchestrator/storyline-run.test.ts`. F-11 re-adds them under its own criterion IDs when the recorded responses exist.

Removed by task 14 on 2026-12-06. Bodies verbatim as they stood in the working tree.

From `test/adapters/model/replay-adapter.test.ts` (needs `import { execFileSync } from 'node:child_process';`; the helpers sat above the first `describe`, the four tests inside `describe('stored storyline responses ...')` after the first `(F-05 AC-11)` test, in place of the restored F-05 placeholder test, which F-11 removes again):

```ts
/** The F-05 marker of hand-written responses, assembled so that this file does not hold it. */
const HAND_WRITTEN_MARKER = ['Hand-written', 'for', 'F-05'].join(' ');

/** Tracked files outside docs/ that contain the text (git grep exits 1 when there is none). */
function trackedFilesWith(text: string): string[] {
  try {
    return execFileSync('git', ['grep', '-l', '-F', text, '--', '.', ':!docs'], { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter((line) => line !== '');
  } catch (error) {
    if ((error as { status?: unknown }).status === 1) {
      return [];
    }
    throw error;
  }
}

/** A stored response as read from the file, in either form (F-10 plan: recorded or hand-written). */
interface FileEntry {
  consumer: string;
  stepSeqNo: number;
  callNo: number;
  placeholder?: unknown;
  recording?: { model?: unknown; recordedOn?: unknown };
  promptHash?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
  selection?: { kind: string; calls?: { tool: string; input: unknown }[] };
  phrasing?: string;
}

/** The stored responses of steps 1 and 2 (closing advisor and accruals). */
function stepOneAndTwo(): FileEntry[] {
  return (storedResponses() as unknown as FileEntry[]).filter(
    (entry) => entry.consumer === 'CLOSING_ADVISOR' || entry.consumer === 'ACCRUALS',
  );
}


  it('leaves no hand-written F-05 marker in the repository outside docs (F-10 AC-17)', () => {
    expect(trackedFilesWith(HAND_WRITTEN_MARKER)).toEqual([]);
  });

  it('gives each stored response of steps 1 and 2 input and output tokens greater than 0 (F-10 AC-17)', () => {
    const entries = stepOneAndTwo();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect([keyText(entry), Number(entry.inputTokens) > 0, Number(entry.outputTokens) > 0]).toEqual([keyText(entry), true, true]);
      expect(Number.isInteger(entry.inputTokens) && Number.isInteger(entry.outputTokens)).toBe(true);
    }
  });

  it('gives each stored response of steps 1 and 2 a 64-character hex prompt hash (F-10 AC-17)', () => {
    for (const entry of stepOneAndTwo()) {
      expect(String(entry.promptHash)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('marks each stored response of steps 1 and 2 with the model and the recording date instead of a placeholder (F-10 AC-17)', () => {
    for (const entry of stepOneAndTwo()) {
      expect(typeof entry.recording?.model === 'string' && entry.recording.model !== '').toBe(true);
      expect(String(entry.recording?.recordedOn)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.placeholder).toBeUndefined();
    }
  });
```

From `test/orchestrator/storyline-run.test.ts`, `describe('storyline replay: steps 1 and 2 of a run (scenes 1 and 2)')`, after the usage-row test:

```ts
  it('counts input and output tokens greater than 0 for CLOSING_ADVISOR and ACCRUALS (F-10 AC-20)', async () => {
    const usage = await usageOf(runId);
    for (const consumer of ['CLOSING_ADVISOR', 'ACCRUALS']) {
      const row = usage.find((entry) => entry.consumer === consumer);
      expect([consumer, Number(row?.inputTokens) > 0, Number(row?.outputTokens) > 0]).toEqual([consumer, true, true]);
    }
  });
```

## UI elements (UI work only)

None. No screen is built (FD-01 to FD-18 do not apply).

## Decisions needed

Decisions 1 to 5 were answered on 2026-12-06 and stay as recorded.

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | AC-17 marker date versus AC-18 "no date". | (a) AC-18 on `selection`/`phrasing` only. | (a), user 2026-12-06. |
| 2 | F-05 AC-33 test and `SCRIPTED` = `false`. | (a) drop the `false` case, `setting.scriptedInvalid`. | (a), user 2026-12-06. |
| 3 | How the live service gets credentials. | (a) the SDK reads the `aicore` binding under `cds bind --exec --profile hybrid`. | (a), user 2026-12-06. |
| 4 | Where `deploymentId` and `modelName` live for a real hub. | (a) `[hybrid]` profile of the user's own `.cdsrc-private.json`. | (a), user 2026-12-06. |
| 5 | Recording entry and placement. | (a) `srv/orchestrator/record-storyline.ts`, script `record:storyline`; outcome check in `srv/orchestrator/`. | (a), user 2026-12-06. |
| 6 | Where the mock model service lives. The lint kit names `mock-bank` explicitly (findings), so a new top-level folder is unlinted unless `tools/lint/` changes, which AC-1 forbids. | (a) Top-level `mock-model/` next to `mock-bank/`; additive lint kit change (one folder name in `run.mjs`, `check-files.mjs`, `run-tsc.mjs`, commit scope `mock-model` in `standards.config.mjs`) plus `eslint.config.mjs`, `tsconfig.json`, `lint:es` scripts and a `CLAUDE.md` map line; AC-1 amended to allow exactly these `tools/lint` lines. (b) Sub-folder `mock-bank/model/`: no lint kit change, but the bank folder then holds a second, unrelated service, and commits use scope `mock-bank`. Recommended: (a). | (a), user 2026-12-06: top-level `mock-model/`; coverage-only additions to the lint kit, eslint.config.mjs, tsconfig.json, scripts and the CLAUDE.md map approved; no rule weakened; spec AC-1 amended. |
| 7 | Tests that wait for the live recording (four AC-17 tests, AC-20 "tokens > 0"). | (a) Remove them from F-10, restore the F-05 placeholder test from `main` unchanged, keep their bodies in "Handed over to F-11" for F-11 to re-add. (b) Keep them as `it.skip` with "(F-11)" in the name: no lint rule blocks it, but `npm test` reports skipped tests and nothing forces F-11 to re-enable them. Recommended: (a). | (a), user 2026-12-06: removed from F-10, bodies kept under "Handed over to F-11"; F-05 placeholder test restored from main. |
| 8 | AC-32 wants an entry saying the model service could not be reached; today a refused connection reads "The model call failed (network)". | (a) New key `model.serviceUnreachable` for every network failure of the live adapter (also a real hub that cannot be reached); the AC-8 network adapter test changes its expected key. (b) Keep `model.callFailed` and accept the "(network)" wording as plain language. Recommended: (a). | (a), user 2026-12-06: new key `model.serviceUnreachable` for every network failure. |
| 9 | How the `mock-model` profile sets `SCRIPTED` = `false` (Q12 c). | (a) Server-start hook (`srv/server.ts`, `cds.on('served')`) writes the setting from `cds.closeworkspace.scripted` of the profile; the setting row shows what the run uses. (b) `run-start.ts` reads the profile value in place of the setting; the `Settings` row keeps `true` while runs go live, which INT-10's switch would later contradict. Recommended: (a). New file `srv/server.ts` is not named by the standards. | (a), user 2026-12-06: `srv/server.ts` writes `SCRIPTED` = `false` at start in the `mock-model` profile; seed stays `true`. |
| 10 | AC-34 says `npx cds watch` and "a run is started", but no service operation starts a run before INT-01/INT-11. | (a) Start the server in the `mock-model` profile with `npx cds-tsx repl --run . --profile mock-model` and call `startRun` in the REPL, as F-06 did; amend AC-34 to "the server started in the `mock-model` profile". (b) Add a development-only start operation now (scope growth, overlaps INT-01). Recommended: (a). | (a), user 2026-12-06: REPL route as in F-06; spec AC-34 amended. |
| 11 | Source of the mock's reply content. | (a) The mock reads the selections from `srv/adapters/model/storyline-responses.json` (no duplicate) and only token counts and consumer tools from `mock-model/model-data.json`; when F-11 changes the stored keys, `model-data.json` must follow or the mock refuses to start. (b) A self-contained copy of the six selections in `model-data.json`: independent of F-11, but a second copy of the storyline to keep in step. Recommended: (a). The stand-in code is not shared: production-side code may not import `test/helpers/`, and refactoring the done helper saves about 15 lines. | (a), user 2026-12-06: the mock reads the selections from the stored responses; `model-data.json` holds token counts only. |

## Verification

```
npx jest test/mock-model test/orchestrator test/adapters/model
npm test
npm run lint
git diff main -- package.json
git diff main --stat -- tools/lint
git grep -n "@sap-ai-sdk" -- srv test mock-model mock-bank
git grep -n -i -E "clientsecret|client_secret|serviceurls|AICORE_SERVICE_KEY" -- . ":!docs"
git grep -n "process.env" -- srv mock-model
git grep -n -E "https?://" -- test
git grep -n -i -E "\bsap\b|joule|@" -- mock-model
npx cds env requires.generativeAiHub --profile mock-model
git log main..HEAD --format=%s
```

`git grep` sees tracked files only; before the commit, the verifier runs the same patterns with ripgrep over the untracked files. Expected: `tools/lint` diff limited to the lines of decision 6 a; the SDK only in `srv/adapters/model/` and its tests; `process.env` none; URLs only `127.0.0.1`/`localhost`; the AC-4 credential grep only the agreed `tools/lint/check-btp.mjs:115`.

Local run (task 19, AC-34): `npm run mock-model`, then `npx cds-tsx repl --run . --profile mock-model` and `startRun` in the REPL; usage `CLOSING_ADVISOR` 2 / 1,550 / 24, `ACCRUALS` 4 / 8,860 / 467.

## Tests written

Written by test-author (tasks 2 and 3), 2026-12-06. Interim state after tasks 4 to 8: `npm test` gives `Test Suites: 2 failed, 42 passed, 44 total`; `Tests: 5 failed, 1010 passed, 1015 total`. The 5 failures are the tests that task 14 moves to F-11.

### Signatures the tests import

| Module | Export the tests use |
|---|---|
| `srv/adapters/model/orchestration.adapter.ts` | `class OrchestrationModelAdapter implements ModelPort`, `constructor(config: OrchestrationConfig, destination?: { url: string })` |
| `srv/adapters/model/index.ts` | `ModelAdapters.live: (() => ModelPort) \| ModelPort`; `defaultModelAdapters(hub?: { config; destination? })` after task 16 |
| `srv/orchestrator/storyline-outcome.ts` | `checkStorylineOutcome(snapshot: StorylineSnapshot): readonly unknown[]` |
| `srv/orchestrator/storyline-recording.ts` | `recordStoryline({ live, now, outputFile?, write })` |
| `srv/orchestrator/scripted-override.ts` | `applyScriptedOverride(): Promise<void>` (task 18) |
| `mock-model/server.ts` | `startMockModel`, `MockModel`, `MockModelAnswer` (task 17) |
| `cds.env.requires.generativeAiHub` | tests set `credentials`, `mockServiceUrl`, `deploymentId`, `modelName`, `resourceGroup` with `configureHub()` and remove them with `unconfigureHub()` |

The stand-in (`test/helpers/hub-stand-in.ts`) speaks the completion API of `@sap-ai-sdk/orchestration` 2.19.1: `POST <url>/v2/inference/deployments/<id>/v2/completion`, header `ai-resource-group`, body `config.modules.{prompt_templating.{prompt.{template,tools},model.{name,params}},filtering}`; answers `final_result.choices[0].{message.{content,tool_calls},finish_reason}` and `final_result.usage.{prompt_tokens,completion_tokens}`. The mock model service answers in the same shape.

### Tests

| File | Criteria | Result now |
|---|---|---|
| `test/helpers/hub-stand-in.ts` | AC-5 to AC-14, AC-22 to AC-24 | compiles, lint clean |
| `test/adapters/model/orchestration-adapter.test.ts` | AC-5 to AC-11, AC-13 (AC-32 after task 14) | green |
| `test/orchestrator/live-run.test.ts` | AC-5, AC-6, AC-7, AC-14, AC-24 | green |
| `test/orchestrator/live-failures.test.ts` | AC-8 to AC-12 | green |
| `test/orchestrator/storyline-outcome.test.ts` | AC-22, AC-23 | green |
| `test/orchestrator/storyline-recording.test.ts` | AC-22, AC-23, AC-35 (relabelled by task 14) | green |
| `test/orchestrator/run-start.test.ts` (changed) | AC-2, AC-15, AC-16 | green |
| `test/adapters/model/replay-adapter.test.ts` (changed) | AC-18, AC-20 | green except the four AC-17 tests that task 14 removes |
| `test/orchestrator/storyline-run.test.ts` (changed) | AC-19, AC-20, AC-21 | green except "tokens > 0", which task 14 removes |

### Manual or not automated

- AC-1, AC-3, AC-4, AC-27, AC-36: commands of task 20.
- AC-34: local run of task 19, recorded in `verification.md`.
- AC-17, AC-25, AC-26: moved to F-11; recorded as such in `verification.md`.
- AC-2: `npm test` run by spec-verifier.

### Amendment (tasks 14 and 15), written by test-author 2026-12-06

Run: `npx jest test/mock-model test/server.test.ts test/orchestrator/mock-model-run.test.ts test/orchestrator/scripted-override.test.ts test/orchestrator/run-start.test.ts test/adapters/model/orchestration-adapter.test.ts`. `npm test` now: `Test Suites: 6 failed, 42 passed, 48 total`; `Tests: 5 failed, 1010 passed, 1015 total` (4 suites do not compile yet because their modules are missing, so their tests are not counted).

Task 14 (existing tests): the four `(F-10 AC-17)` tests and the `tokens > 0 (F-10 AC-20)` test removed (bodies above); the F-05 placeholder test restored from `main` byte for byte; `storyline-recording.test.ts` relabelled (AC-23, AC-35); the network test of `orchestration-adapter.test.ts` renamed `rejects a network error as the model service being unreachable (F-10 AC-8, AC-32, R7)` and expects `model.serviceUnreachable` with `args: []`.

#### Exports the new tests import (the developer implements against these)

| Module | Export |
|---|---|
| `mock-model/server.ts` | `startMockModel(options: MockModelOptions): Promise<MockModel>`; `MockModelOptions { port: number; responsesFile?: string; dataFile?: string }`; `MockModel { url: string; answers: readonly MockModelAnswer[]; close(): Promise<void> }`; `MockModelAnswer { key: string; status: number; body: unknown }` (contract unchanged). `url` is `http://127.0.0.1:<port>`; `answers` holds every answer in arrival order, `body` the parsed JSON sent; an error answer has `key` `""` or the key it could not serve. A rejection of `startMockModel` on invalid data (either direction of the token/response match). |
| `srv/orchestrator/scripted-override.ts` | `applyScriptedOverride(): Promise<void>` (contract unchanged; must reject for a value other than `true`/`false` before writing). |
| `srv/server.ts` | No export needed; registers `applyScriptedOverride` on `served`. CAP loads it through `cds.utils.import` (`require` under Jest), so it runs in every `cds.test` suite: it must do nothing when `cds.env.closeworkspace` is absent. |
| `srv/orchestrator/hub-config.ts` | missing-binding name exactly `binding generativeAiHub or mockServiceUrl`. |
| `test/helpers/mock-model.ts` (new, test-author) | `FORBIDDEN_IDENTITY`, `FORBIDDEN_FIGURES`, `MOCK_USAGE`, `MOCK_RUN_KEYS`, `MOCK_DATA_FILE`, `startRecordingProxy`, `writeMockFiles`, `spyOnReplay`, answer readers. |

Mock answer details the tests assert (from the contract): content type `application/json`; `request_id` `mock-<CONSUMER>-<step>-<call>`; `final_result.created` `0`; `final_result.model` = requested model name; final result `content: "Done."`, `finish_reason: "stop"`; 400 message contains `not a valid completion request`; 405 with header `Allow: POST`; one `cds.log('mock-model')` line per request containing the key, never a body (no `prompt_templating`, no tool names in the log line).

#### Tests

| File | Test (abridged) | Criterion | Result now |
|---|---|---|---|
| `test/adapters/model/orchestration-adapter.test.ts` | rejects a network error as the model service being unreachable | AC-8, AC-32, R7 | fails: receives `model.callFailed` `network` |
| `test/orchestrator/run-start.test.ts` | names the mock service address mockServiceUrl as the alternative to the binding | AC-15 | fails: message reads `binding generativeAiHub` only |
| `test/orchestrator/run-start.test.ts` | accepts the start without a binding; sends the model calls of the default live adapter to the configured address; reaches the storyline outcome through that address (hub stand-in at `mockServiceUrl`, no `modelAdapters`) | AC-15, AC-28, R1 | fail: start refused, `Missing: binding generativeAiHub` |
| `test/mock-model/server.test.ts` | 127.0.0.1 only; six SDK requests of steps 1 and 2 (bodies captured from the live adapter) get 200 JSON, keys `CLOSING_ADVISOR/1/1` to `ACCRUALS/2/4`, request IDs, model name, tokens of `model-data.json`; accruals call 2 builds the eight material documents; same body twice and a second instance byte-identical; intercompany tools 404 with message and no `final_result`; phrasing 404; accruals call 5 404; `not json` 400; `{}` 400; GET 405 `Allow: POST`; other path 404; live adapter rejects intercompany with `model.callFailed` `404`; live adapter gets accruals call 1 with 820/22; no identity in replies, data file, log; no body in log; start refused when a token entry or a stored response is missing | AC-28, AC-30, AC-31, AC-33, AC-34, AC-36, R4, R7, R8, TEST-04 | suite fails: `Cannot find module '../../mock-model/server'` |
| `test/orchestrator/mock-model-run.test.ts` | run on the mock (default adapters, `mockServiceUrl`, no binding): storyline outcome, 25,000.00 posted at the limit, 48,200.00 held, replay spies 0, six answers 200 in key order, accruals ≤ 8; no figure, account, company code or date in any reply, `created` 0, no phrasing served; usage 2/1,550/24 and 4/8,860/467 equal to the mock's reported sums, > 0 | AC-28, AC-29, AC-30, AC-36, R1, R4, R13 | suite fails: `Cannot find module` |
| same | two runs on a freshly loaded seed with two mock instances (second through a recording proxy): same answers in order, same outcome; every tool-input value occurs in a tool message of the same request; only `5000002001` to `5000002008` | AC-29, AC-31, R4 | same |
| same | nothing listening at `mockServiceUrl`: run starts, step 1 `FAILED` < 15 s, `model.serviceUnreachable` entry, no AGENT_CLOSE_01 event, no usage row, replay 0, nothing posted, run `FAILED` | AC-32, R7 | same |
| same | mock without accruals call 3 (temporary data files): 404 answer, step 2 `FAILED` with `model.callFailed`, nothing posted or proposed, step 1 `DONE` | AC-33, R7 | same |
| `test/orchestrator/scripted-override.test.ts` | absent: stays `true`; `false`: becomes `false`; `true`: becomes `true`; `maybe`: rejects, stays `true` | AC-34, Q12, Q4, G7 | suite fails: `Cannot find module '../../srv/orchestrator/scripted-override'` |
| `test/server.test.ts` | `cds.test(ROOT, '--profile', 'mock-model')` (restores `CDS_ENV` after start): profile hub config local, no credentials; `Settings('SCRIPTED')` = `false` after start; a run on a started mock without touching the setting reaches the outcome, 6 replies, usage of AC-30 | AC-34, AC-30, Q12, R1 | suite fails: `Cannot find module '../mock-model/server'` (after task 17: fails on `SCRIPTED` until task 18) |

#### Manual or not automated (amendment)

- AC-34 local run (`npm run mock-model`, REPL in the `mock-model` profile): task 19, `verification.md`.
- AC-36: grep of task 20; the tests above start and stop every mock themselves.
