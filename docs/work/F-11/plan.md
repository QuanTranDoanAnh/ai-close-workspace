---
id: F-11
branch: feature/20261206_02_realistic-mock-model
parallel-safe: no
---

# Plan for F-11

## Approach

F-11 extends the F-10 local mock model service (`mock-model/`) and the F-10 live path; it adds no CDS element, no service action and no screen. The mock gains three lookup endpoints of the model access API (deployment, resource group, model list), checks deployment, resource group and model on every completion request, waits a fixed delay per call key from its own data, and answers one armed failure per call key from a scenario named at start (Q2, Q3). On the CAP side, a readiness check in `srv/adapters/model/` asks the configured model service before a live run is created (Q9), and the live adapter maps two more causes (rate limit, input filter) to their own texts (Q5). The pattern is F-10 itself: `mock-model/server.ts` and `model-replies.ts` (data loaded and checked once at start, `node:http`, `cds.log`), `orchestration.adapter.ts` `failureOf`, and the `run-start.ts` refusal of F-10 AC-15 (`requestError` before anything is written). Policy and impact code is not touched; the readiness check decides nothing but maps HTTP answers to text keys.

Preconditions: F-10 is merged into `main` before the F-11 branch is opened (decision 7), so that `git diff main -- package.json` (AC-3) shows only F-11 changes. Branch per GIT-02: `feature/20261206_02_realistic-mock-model`.

## Contract change

### CDS model and service definition

None. No entity, element, enum value or action changes. `ModelUsageStats` keeps its elements; the readiness check never writes to it (R13).

### Error statuses and their documentation source (AC-29, Q5)

Sources read for this plan (public, fetched 2026-12-06; the spec versions are those shipped with the installed SDK, `@sap-ai-sdk/*` 2.19.1):

- [S1] AI Core API, OpenAPI 3.0, version 2.42.0: `https://github.com/SAP/ai-sdk-js/blob/v2.19.1/packages/ai-api/src/spec/AI_CORE_API.yaml`
- [S2] Orchestration v2 API, OpenAPI 3.0, version 1.13.2: `https://github.com/SAP/ai-sdk-js/blob/v2.19.1/packages/orchestration/src/spec/api.yaml`
- [S3] SAP Cloud SDK for AI documentation, orchestration chat completion: `https://github.com/SAP/ai-sdk/blob/7c4a1194caa9333fa7a7a9c7b0177d300d3011ba/docs-js/orchestration/chat-completion.mdx`

| Case | Request | Status the mock answers | Source | Confirmed? |
|---|---|---|---|---|
| Unknown deployment (AC-9) | `GET /v2/lm/deployments/{id}` | 404 | [S1] path `/lm/deployments/{deploymentId}`, `get`, response `'404'`: `AiNotFound` "The specified resource was not found" | Yes |
| Unknown deployment on the completion path | `POST /v2/inference/deployments/{id}/v2/completion` | 404 | [S1] same response, applied to the inference path; [S2] documents only `'400'` and `default` for `/completion` | No: decision 1 |
| Known deployment, other resource group (AC-10) | `GET /v2/lm/deployments/{id}` and completion | 404 | [S1] `AiNotFound`; the resource group header scopes the lookup, but no source says a deployment of another group is "not found" | No: decision 1 |
| Resource group unknown (AC-10, telling AC-9 and AC-10 apart) | `GET /v2/admin/resourceGroups/{resourceGroupId}` | 404 | [S1] path `/admin/resourceGroups/{resourceGroupId}`, `get`, response `'404'`: `BckndNotFound` | Yes (endpoint use: decision 1) |
| Missing resource group, lookup (AC-11) | `GET /v2/lm/deployments/{id}` without `AI-Resource-Group` | 400 | [S1] parameter `AiresourceGroupHeader` `required: true`; `get` response `'400'`: `AiBadRequest` "The specification of the resource was incorrect" | Yes |
| Missing resource group, completion (AC-11) | completion without `AI-Resource-Group` | 400 | [S2] parameter `AIResourceGroup` is `required: false` on `/completion` ("feedback specific"); no source states a refusal | No: decision 2 |
| Model not served, completion (AC-12) | completion with `model.name` = `other-model` | 400, error `location` `LLM Module` | [S2] `/completion` response `'400'` `BadRequest`; schema `Error` example `code: 400`, `message: "Model name must be one of ['gpt-4o-mini', ...]"`, `location: 'LLM Module'` | Yes |
| Model not served, readiness (AC-12) | `GET /v2/lm/scenarios/foundation-models/models` | 200, list without `other-model` | [S1] path `/lm/scenarios/{scenarioId}/models`, `get` (`scenario.query_models`), `'200'` `AiModelList` | Yes |
| Server error (AC-13) | completion | 500 | [S2] only `default: CommonError`; `ErrorStreaming` example `code: 500`; [S3] lines 236 to 238 name "Internal Service errors" without a status | No: decision 3 |
| Rate limit (AC-14) | completion | 429 | [S3] lines 236 to 238 name "Too many requests" without a status; [S1] documents 429 (`KpiTooManyRequests`) only for the KPI API | No: decision 3 |
| Input filter (AC-16) | completion | 400, error `location` `Filtering Module - Input Filter` | [S3] line 1078: "The `chatCompletion()` method can throw an error with HTTP status code `400` if content filters hit."; [S2] `'400'` `BadRequest`. The `location` text is the F-10 stand-in value; no source states it | Status yes |
| Output filter (AC-17) | completion | 200, `finish_reason` `content_filter`, empty content | [S2] schema of `finish_reason`: "'content_filter' if content was omitted due to a filter ..."; [S3] line 1079: "In case of a `200` HTTP response, the `getContent()` method can throw an error if the output filters hit." | Yes |
| Reply slower than 15 s (AC-15) | completion | 200 after 16,000 ms | no status case | n/a |
| Malformed reply, figure in tool call (AC-18, AC-19) | completion | 200 | no status case | n/a |
| No reply for the request (F-10 AC-33, kept) | completion | 404 | mock-only case of F-10, not a hub case | n/a |

Until decisions 1 to 3 are answered, the build uses the "Status the mock answers" column; changing a status later touches only `mock-model/` data and code and the AC-29 test table.

### Mock model service HTTP surface (`mock-model/`)

No authentication, no token endpoint (Q6). Every answer is `Content-Type: application/json`, whatever the `Accept` header (AC-23). Error body on `/v2/lm/` and `/v2/admin/` paths (shape of [S1] `AiApiError`): `{ "error": { "code": "<NOT_FOUND|BAD_REQUEST|METHOD_NOT_ALLOWED>", "message": "<plain English naming the deployment, resource group or model>", "requestId": "mock-error", "target": "<path>" } }`. Error body on the completion path: unchanged F-10 shape `{ "error": { "request_id", "code": <status>, "message", "location" } }`.

| Request | Answer |
|---|---|
| `GET /v2/admin/resourceGroups/{rg}` | 200 `{ "resourceGroupId": rg, "status": "PROVISIONED" }` when `rg` is in `resourceGroups` of the data; else 404 naming `rg` |
| `GET /v2/lm/deployments/{id}`, header `AI-Resource-Group` | no header: 400 naming the missing resource group; `id` unknown: 404 naming `id`; `id` known in another group: 404 "Deployment `id` does not belong to resource group `rg`."; else 200 `{ "id", "deploymentUrl": "<base>/v2/inference/deployments/<id>", "scenarioId": "orchestration", "status": "RUNNING", "targetStatus": "RUNNING" }` |
| `GET /v2/lm/scenarios/foundation-models/models`, header `AI-Resource-Group` | no header: 400; else 200 `{ "count": n, "resources": [{ "model": "<name>", "executableId": "mock-executable", "description": "Synthetic model of the local model service.", "versions": [] }] }` with the models of the deployments in that group; other scenario: 404 |
| Other method on these three paths | 405, header `Allow: GET` |
| `POST /v2/inference/deployments/{id}/v2/completion` | checks in this order: header `AI-Resource-Group` present (400, decision 2); deployment known (404); deployment in that group (404, decision 1); body a completion request (400, as F-10); `model.name` served by the deployment (400, `location` `LLM Module`); then the key; then an armed failure for the key, else the stored reply (or 404 "no reply", F-10) |
| Other method on the completion path, other path | 405 / 404 as F-10 |

The deployment ID pattern of F-10 (`[A-Za-z0-9-]+`) stays.

### Mock data (`mock-model/model-data.json`, extended)

```json
{
  "note": "Synthetic data of the local mock model service. Token counts and delays are invented and are not real model usage.",
  "resourceGroups": ["default"],
  "deployments": [{ "id": "mock-deployment", "resourceGroup": "default", "models": ["mock-model"] }],
  "consumers": { "...": "unchanged" },
  "tokens": [
    { "consumer": "CLOSING_ADVISOR", "stepSeqNo": 1, "callNo": 1, "inputTokens": 640, "outputTokens": 18, "delayMs": 1200 },
    { "consumer": "CLOSING_ADVISOR", "stepSeqNo": 1, "callNo": 2, "inputTokens": 910, "outputTokens": 6, "delayMs": 800 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 1, "inputTokens": 820, "outputTokens": 22, "delayMs": 1500 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 2, "inputTokens": 1480, "outputTokens": 196, "delayMs": 3200 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 3, "inputTokens": 2950, "outputTokens": 240, "delayMs": 3800 },
    { "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 4, "inputTokens": 3610, "outputTokens": 9, "delayMs": 900 }
  ]
}
```

Token counts unchanged from F-10 (Q4; sums 2 / 1,550 / 24 and 4 / 8,860 / 467). `delayMs`: integer, 0 to 14,000 (zod); every deployment's `resourceGroup` must be in `resourceGroups`. Delays to the first decision point (accruals calls 1 to 3, steps run in parallel): 8,500 ms plus tool work, under 45 s (AC-5).

### Scenarios (`mock-model/scenarios.json`, new)

```json
{
  "note": "Synthetic failure scenarios of the local mock model service.",
  "scenarios": {
    "server-error-accruals-2-2": [{ "key": "ACCRUALS/2/2", "failure": "SERVER_ERROR" }],
    "rate-limit-advisor-1-1": [{ "key": "CLOSING_ADVISOR/1/1", "failure": "RATE_LIMIT" }],
    "slow-reply-advisor-1-1": [{ "key": "CLOSING_ADVISOR/1/1", "failure": "SLOW_REPLY", "delayMs": 16000 }],
    "input-filter-accruals-2-1": [{ "key": "ACCRUALS/2/1", "failure": "INPUT_FILTER" }],
    "output-filter-accruals-2-1": [{ "key": "ACCRUALS/2/1", "failure": "OUTPUT_FILTER" }],
    "malformed-reply-accruals-2-3": [{ "key": "ACCRUALS/2/3", "failure": "MALFORMED_REPLY" }],
    "figure-in-tool-call-accruals-2-3": [{ "key": "ACCRUALS/2/3", "failure": "FIGURE_IN_TOOL_CALL", "addInput": { "amount": "48000.00" } }]
  }
}
```

| Failure | Answer for the armed key |
|---|---|
| `SERVER_ERROR` | 500, `location` `LLM Module`, message "Internal server error." |
| `RATE_LIMIT` | 429, message "Too many requests. Try again later." |
| `SLOW_REPLY` | the stored reply after `delayMs` (must be greater than 15,000), whether delays are on or off |
| `INPUT_FILTER` | 400, `location` `Filtering Module - Input Filter`, message "The prompt was blocked by the input filter." |
| `OUTPUT_FILTER` | 200, content `""`, no tool calls, `finish_reason` `content_filter`, usage of the key |
| `MALFORMED_REPLY` | 200, the stored tool calls with `arguments` = `"{"` for the first call |
| `FIGURE_IN_TOOL_CALL` | 200, the stored reply with `addInput` merged into the input of its first `requestPosting` call |

Start-up validation (zod, plain-language error, `main.ts` logs it and sets exit code 1, AC-21): the named scenario exists (the message lists the known names); `failure` is one of the seven kinds; `key` matches `^[A-Z_]+/\d+/\d+$` and has a stored reply; `SLOW_REPLY` has `delayMs` greater than 15,000 and at most 20,000; `FIGURE_IN_TOOL_CALL` has `addInput` and its key's reply has a `requestPosting` call. No scenario named: every call is answered normally.

### Mock code interfaces (`mock-model/server.ts`)

```ts
export interface MockModelOptions {
  port: number;
  responsesFile?: string;
  dataFile?: string;
  scenariosFile?: string;               // default mock-model/scenarios.json
  scenario?: string;                    // name in scenariosFile; none = no armed failure (Q2)
  delays?: boolean;                     // default false; main.ts passes true unless --no-delay (Q3)
  sleep?: (ms: number) => Promise<void>; // default setTimeout-based; tests pass a recorder (AC-25)
}
export interface MockModelAnswer { key: string; status: number; body: unknown; delayMs: number } // completion requests only
export interface MockModelLookup { path: string; status: number }                              // the three GET endpoints
export interface MockModel { url: string; answers: readonly MockModelAnswer[]; lookups: readonly MockModelLookup[]; close(): Promise<void> }
```

- `answers` keeps only completion requests (F-10 tests count them). An armed failure records the call key, not `""`. Refusals before a key is known (no group, unknown deployment, other group, bad body, model not served) record `""`.
- `close()` also cancels pending delay timers, so an aborted slow call leaves nothing behind.
- `main.ts`: `--scenario <name>`, `--no-delay`; one start line names scenario (or none) and whether delays are on. One log line per request: method, path, status, key, delay in ms; never a body (R8).
- Files: `mock-model/model-access.ts` (resource groups, deployments, models: the lookup answers and the completion checks), `mock-model/scenarios.ts` (load, validate, failure answers); `server.ts` keeps routing, delay and recording (each file under 400 lines, TS-07).

### Readiness check (`srv/adapters/model/model-readiness.adapter.ts`, new; Q9)

```ts
export type ModelReadiness = { ok: true } | { ok: false; status: number; text: { key: string; args: string[] } };
export function checkModelReadiness(target: { config: OrchestrationConfig; destination: { url: string } }): Promise<ModelReadiness>;
```

Node's built-in `fetch`, no SDK, no new dependency. One `AbortSignal.timeout(10_000)` for the whole check (AC-27: under 15 s). Requests, in this order, each with headers `AI-Resource-Group: <resourceGroup>` and `Accept: application/json`:

1. `GET <url>/v2/lm/deployments/<deploymentId>`: 200 continue; 404 go to 2; other status: `{ ok: false, status: 503, text: model.startCheckFailed [<status>] }`.
2. Only after a 404: `GET <url>/v2/admin/resourceGroups/<resourceGroup>`: 404 gives `400 model.resourceGroupNotAllowed [deploymentId, resourceGroup]`; 200 gives `400 model.deploymentNotFound [deploymentId]`; other: `503 model.startCheckFailed`.
3. `GET <url>/v2/lm/scenarios/foundation-models/models`: 200 and a `resources[].model` equal to `modelName` (zod-checked body) continue; 200 without it: `400 model.modelNotAvailable [modelName, deploymentId]`; other status or invalid body: `503 model.startCheckFailed`.
4. No HTTP answer (refused, reset, timeout): `503 model.serviceUnreachableAtStart`.

It sends no completion request and goes nowhere near `model-calls.ts`, so nothing is counted in `ModelUsageStats` (R13). One `cds.log('model')` line per refusal with the status; never a body.

Wiring:

- `srv/adapters/model/index.ts`: `ModelAdapters` gains `ready?: () => Promise<ModelReadiness>`. `defaultModelAdapters(hub)` sets `ready` only when `hub.destination` is set (decision 6, option a). Tests that pass their own `modelAdapters` have no `ready`, so F-10 stand-in tests are not affected.
- `srv/orchestrator/run-start.ts`: `modelPortOf` becomes async. When not scripted and the adapters have `ready`, it awaits `ready()`. On `{ ok: false }` it throws `requestError(status, text)` before `createRun`: no run, no plan step, no trace event. Scripted runs never call `ready` (AC-22).
- `srv/orchestrator/hub-config.ts`: header comment only ("the address is probed by the readiness check").

### Live adapter failure mapping (`orchestration.adapter.ts`, `failureOf`)

| Answer | Before (F-10) | After (F-11) |
|---|---|---|
| HTTP 429 | `model.callFailed [429]` | `model.tooManyRequests []` |
| HTTP 400 with `location` matching `/input filter/i` | `model.replyFiltered []` | `model.requestBlocked []` (decision 4) |
| 200, `finish_reason` `content_filter` | `model.replyFiltered []` | unchanged |
| no HTTP answer, axios error | `model.serviceUnreachable []` | unchanged |
| aborted at 15 s | `model.timeout [15]` (in `model-calls.ts`) | unchanged |
| invalid answer, malformed arguments | `model.answerInvalid []` | unchanged |
| any other status (500, 502, 404, 400) | `model.callFailed [<status>]` | unchanged |

Deployment, resource group and model refusals are caught at the start (readiness). A refusal at call time (for example a real hub without readiness, decision 6) keeps `model.callFailed [<status>]`, as F-10 AC-33 requires for the mock's 404.

### Texts (`srv/_i18n/i18n.properties`; AC-30)

New keys (`#YMSG`):

| Key | Comment | Text |
|---|---|---|
| `model.deploymentNotFound` | `#YMSG: Live run start refused: the model service has no such deployment. {0}: deployment ID` | The model service has no deployment {0}, so the run did not start. Check the configured deployment and start the run again. |
| `model.resourceGroupNotAllowed` | `#YMSG: Live run start refused: the deployment cannot be used in the configured resource group. {0}: deployment ID, {1}: resource group` | The deployment {0} cannot be used in resource group {1}, so the run did not start. Check the configured resource group and start the run again. |
| `model.modelNotAvailable` | `#YMSG: Live run start refused: the deployment does not offer the configured model. {0}: model name, {1}: deployment ID` | The model {0} is not available in deployment {1}, so the run did not start. Check the configured model name and start the run again. |
| `model.serviceUnreachableAtStart` | `#YMSG: Live run start refused: the model service could not be reached` | The model service could not be reached, so the run did not start. Check that the model service is running and start the run again. |
| `model.startCheckFailed` | `#YMSG: Live run start refused: the model service check gave an unexpected answer. {0}: HTTP status` | The model service could not confirm the deployment ({0}), so the run did not start. Start the run again. |
| `model.tooManyRequests` | `#YMSG: Model call failed: the model service refused the call because of too many requests` | The model service received too many requests, so the step stopped (R7). Wait a moment and run the step again. |
| `model.requestBlocked` | `#YMSG: Model call failed: the content filter blocked the request to the model` | The content filter blocked the request to the model, so the step stopped (R7). Run the step again. |

Changed text, same key (F-10 tests check the key only):

| Key | Comment | Text |
|---|---|---|
| `model.replyFiltered` | `#YMSG: Model call failed: the content filter blocked the model reply` | The content filter blocked the model reply, so the step stopped (R7). Run the step again. |

Unchanged and used per cause: `model.serviceUnreachable` (could not be reached, after the start), `model.timeout` (did not answer in time), `model.answerInvalid` (reply could not be read), `model.callFailed` (any other status, "The model call failed (502), ..."). None of the texts above names SAP AI Core, the hub, a mock or a simulation. `model.hubNotConfigured` (F-10 AC-15) is outside the cause list and stays.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | backend-developer | Contract: the eight i18n entries above; `model-data.json` extended exactly as in the contract (loader not yet changed, so only the new fields are added and the F-10 loader schema still accepts them, or the schema is widened in the same step); `mock-model/scenarios.json` as in the contract. `npm run lint:i18n` passes. | `srv/_i18n/i18n.properties`, `mock-model/model-data.json`, `mock-model/scenarios.json` | AC-29, AC-30 |
| 2 | test-author | Amend the F-10 tests and helpers that the new behaviour breaks (decisions 4, 5; F-10 AC-32 amendment): replace the describe `live run with no mock model service listening at the configured address (R7)` in `mock-model-run.test.ts` with the AC-27 tests; change the expected key of `rejects a prompt blocked by the input filter as filtered (F-10 AC-10, R7)` to `model.requestBlocked` and add `(F-11 AC-16)` to its name; make the request helpers of `test/mock-model/server.test.ts` (`sdkRequest`, `send`) use `mock-deployment`, `mock-model` and `AI-Resource-Group: default`; make `startHubStandIn` answer the three lookup paths with 200 (deployment `HUB_CONFIG.deploymentId`, model `HUB_CONFIG.modelName`) without adding them to `requests`; make `startRecordingProxy` forward `ai-resource-group` and send no body on `GET`. Assertions of all other F-10 tests stay as they are. | `test/orchestrator/mock-model-run.test.ts`, `test/adapters/model/orchestration-adapter.test.ts`, `test/mock-model/server.test.ts`, `test/helpers/hub-stand-in.ts`, `test/helpers/mock-model.ts` | AC-2, AC-27 |
| 3 | test-author | Failing mock-level tests: lookups and completion checks, statuses per the AC-29 table, scenarios and their validation, delays through the `sleep` recorder and one fake-timer delay test, HTML requests, identity and figure scans, mock imports. | `test/mock-model/model-access.test.ts`, `test/mock-model/scenarios.test.ts`, `test/mock-model/latency.test.ts`, `test/mock-model/no-identity.test.ts` | AC-3, AC-4, AC-7, AC-11, AC-13 to AC-19 (mock answers), AC-21, AC-23, AC-24, AC-25, AC-29 |
| 4 | test-author | Failing adapter tests: readiness mapping against the running mock and against an unused local address; failure texts per cause through `renderText`, 502, and the forbidden-word scan of all cause texts. | `test/adapters/model/model-readiness-adapter.test.ts`, `test/adapters/model/failure-texts.test.ts` | AC-9, AC-10, AC-12, AC-27, AC-30 |
| 5 | test-author | Failing end-to-end tests through `startRun` (default adapters, mock on port 0, `configureMock`): readiness refusals, the after-start unreachable case, every armed failure, determinism, the scripted override, delays on with the `sleep` recorder, usage. | `test/orchestrator/mock-readiness.test.ts`, `test/orchestrator/mock-failures.test.ts`, `test/orchestrator/mock-latency-run.test.ts`, `test/helpers/mock-model.ts` (scenario start and sleep recorder helpers) | AC-4, AC-6, AC-7, AC-8, AC-9, AC-10, AC-12 to AC-20, AC-22, AC-27, AC-28 |
| 6 | backend-developer | Mock model access: load and check `resourceGroups`, `deployments`, `delayMs`; the three lookup endpoints; the completion checks in the contract order; JSON on every path; `lookups` list; delays with the `sleep` option and the `delays` flag; delay in the request log line; timers cancelled on `close()`. | `mock-model/model-access.ts` (new), `mock-model/model-replies.ts`, `mock-model/server.ts` | AC-4, AC-7, AC-8, AC-9 to AC-12 (mock side), AC-23, AC-24, AC-29 |
| 7 | backend-developer | Mock scenarios: load and validate `scenarios.json`, the seven failure answers, `--scenario` and `--no-delay` in `main.ts`, exit code 1 with a plain message for an invalid scenario. | `mock-model/scenarios.ts` (new), `mock-model/server.ts`, `mock-model/main.ts` | AC-13 to AC-21, AC-24 |
| 8 | backend-developer | Live side: `checkModelReadiness`; `ready` in `ModelAdapters` and `defaultModelAdapters`; async `modelPortOf` refusing before `createRun`; `failureOf` rows for 429 and the input filter; `hub-config.ts` comment. | `srv/adapters/model/model-readiness.adapter.ts` (new), `srv/adapters/model/index.ts`, `srv/adapters/model/orchestration.adapter.ts`, `srv/orchestrator/run-start.ts`, `srv/orchestrator/hub-config.ts` | AC-9, AC-10, AC-12, AC-13 to AC-19 (live side), AC-22, AC-27, AC-28, AC-30 |
| 9 | backend-developer | Local run (AC-26), as F-10 `local-run.md`: `npm run mock-model` (delays on) plus `npm run watch:mock-model`, storyline run with elapsed time to the 48,200.00 EUR proposal and `ModelUsageStats`; then `npm run mock-model -- --scenario server-error-accruals-2-2`, same run; then `npm run mock-model -- --scenario no-such-scenario` (exit code). Record commands, output, mock log lines and elapsed times. Run `npm run lint` and `npm test`; set the F-11 row in `docs/work/STATUS.md` (title unchanged, table format unchanged). | `docs/work/F-11/local-run.md`, `docs/work/STATUS.md` | AC-1, AC-2, AC-4, AC-5, AC-6, AC-26, AC-31 |

Order: 1, then 2 to 5 (tests; 3 to 5 red, 2 green against F-10 code except the AC-27 and AC-16 tests), then 6 and 8 in parallel (no shared file), then 7 (shares `server.ts` with 6), then 9. Commits per coherent step, for example `test(mock-model): add failing f-11 mock tests`, `feat(mock-model): check deployments and add delays`, `feat(mock-model): arm failures from a named scenario`, `feat(adapters): check model readiness before a live run`. Verification afterwards by `spec-verifier` into `docs/work/F-11/verification.md`; no `fiori-reviewer` (nothing under `app/`).

## Tests to write first

Every test name carries `(F-11 AC-n)` and the rule ID where one applies (TEST-03). Every test that uses the mock starts it with `startMockModel({ port: 0, ... })` and closes it in `afterAll` (AC-25). No test waits a real delay above 1 second: delays are on only with a recording `sleep` that resolves at once, and the only long wait (AC-15) runs under fake timers.

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-27 (amends F-10 AC-32), R7, R13 | `test/orchestrator/mock-model-run.test.ts` (replaced describe) and `test/orchestrator/mock-readiness.test.ts` | `mockServiceUrl` = `unusedLocalUrl()`: `startRun` rejects within 15 s with status 503 and the rendered `model.serviceUnreachableAtStart` text; no `Runs`, `PlanSteps`, `TraceEvents` row; no `ModelUsageStats` row; replay spy 0 calls. |
| AC-9, R7, R13 | `test/orchestrator/mock-readiness.test.ts` | `deploymentId` `unknown-deployment`: `mock.lookups` holds the deployment lookup with 404, its body names `unknown-deployment`; start refused, status 400, `model.deploymentNotFound` text naming `unknown-deployment`; `mock.answers` empty (no completion request); no run, plan step, trace event, usage row, journal line. |
| AC-10, R7 | same | `resourceGroup` `other`: deployment lookup 404 naming `mock-deployment` and `other`; resource group lookup 404; refusal text `model.resourceGroupNotAllowed`; otherwise as AC-9. |
| AC-12, R7 | same | `modelName` `other-model`: deployment lookup 200, model list 200 without `other-model`; refusal text `model.modelNotAvailable` naming `other-model`; otherwise as AC-9. |
| AC-28, R7 | same | Mock on port 0, default configuration; `startRun` called directly; `mock.close()` started in the same tick as `startRun` resolves (before the `setImmediate` of the steps), then `await settled`: the lookups were answered 200; step 1 `FAILED` with `model.serviceUnreachable`; no trace event for the call; not counted; replay spy 0; run `FAILED`. |
| AC-9 to AC-12, AC-27, AC-30 | `test/adapters/model/model-readiness-adapter.test.ts` | `checkModelReadiness` against the mock: `{ ok: true }` for the common preconditions; the three refusals with status 400 and key and args as in the contract; against `unusedLocalUrl()`: 503 `model.serviceUnreachableAtStart`; against a stand-in answering 500 on the lookup: 503 `model.startCheckFailed ['500']`. |
| AC-11, AC-29 | `test/mock-model/model-access.test.ts` | Direct `fetch`: deployment lookup without `AI-Resource-Group`: 400, JSON error body naming the missing resource group; storyline completion for `mock-deployment` without the header: 400, body names the missing resource group, no `final_result`; resource group lookup for `other`: 404; completion for `unknown-deployment`: 404; completion with `other-model`: 400 with `location` `LLM Module`. |
| AC-29 | `test/mock-model/model-access.test.ts`, `test/mock-model/scenarios.test.ts` | A table in the test equal to the plan's status table (case, status); each case sent directly gives exactly that status. |
| AC-13, AC-14, AC-16, AC-17, AC-18, AC-19 (mock side) | `test/mock-model/scenarios.test.ts` | Mock started with each scenario: the armed key gets the failure answer of the contract (status, `location`, `finish_reason`, `"{"` arguments, `amount` `48000.00` added to the first `requestPosting`); every other key gets the same body as without a scenario. |
| AC-21 | `test/mock-model/scenarios.test.ts` | `startMockModel` rejects, with a message naming the problem, for: unknown scenario name, failure `EXPLODE`, key `ACCRUALS-2-2`, key `ACCRUALS/2/9`, `SLOW_REPLY` with 9,000 ms; `main.ts` run with `--scenario no-such-scenario` through `tsx` ends with exit code 1 and the plain message (child process, port 0). |
| AC-4, AC-7, R1 | `test/mock-model/latency.test.ts` | With `delays: true` and a recording `sleep`: one sleep per completion with exactly the `delayMs` of its key, recorded in `answers[].delayMs`; every `delayMs` under 15,000; sum of accruals calls 1 to 3 under 45,000. With `delays: false`: no sleep call, `delayMs` 0. Fake-timer test with the default `sleep`: no answer at `delayMs - 1`, answer at `delayMs`. |
| AC-4, AC-6, AC-8, R1, R13 | `test/orchestrator/mock-latency-run.test.ts` | Run with delays on and a recording `sleep`: storyline outcome (25,000.00 EUR posted without approval, 48,200.00 EUR held); six answers, each sleep equal to its key's `delayMs`; every reply body has integer input, output, total greater than 0 with total = input + output; usage `CLOSING_ADVISOR` 2 / 1,550 / 24, `ACCRUALS` 4 / 8,860 / 467, equal to the sums in `answers`. Second mock and run on a reset seed: same answer bodies per key, same delays, same token counts, same documents `0100000001` to `0100000007`. |
| AC-7 | `test/orchestrator/mock-latency-run.test.ts` | Run with delays off: no sleep call; the F-10 AC-28 to AC-31 tests stay green unchanged (evidence: their names in the `npm test` output). |
| AC-13, AC-20, R7 | `test/orchestrator/mock-failures.test.ts` | Scenario `server-error-accruals-2-2`: exactly one answer with key `ACCRUALS/2/2` (status 500); step 2 fails as R7 requires (entry `model.callFailed` `500`, no trace event for the call, not counted, replay 0, nothing posted from it, run `FAILED`); step 1 `DONE`; `ACCRUALS` usage counts call 1 only (1 / 820 / 22). Run twice on a reset seed: same key, same answer; all other answer bodies equal to a run without scenario. |
| AC-14, R7 | same | `rate-limit-advisor-1-1`: one answer 429 for `CLOSING_ADVISOR/1/1`; step 1 fails as R7 requires with `model.tooManyRequests`. |
| AC-15, R7 | same (fake timers, as F-10 AC-9: `createPlannedRun`, `runAgentStep`, `advanceTime`) | `slow-reply-advisor-1-1`: step 1 `IN_PROGRESS` at 14 s; `FAILED` after 15 s with `model.timeout`; no trace event, not counted, one request. |
| AC-16, R7 | same | `input-filter-accruals-2-1`: answer 400; step 2 fails with `model.requestBlocked`; no further answer for step 2. |
| AC-17, R7 | same | `output-filter-accruals-2-1`: answer 200 with `content_filter`; step 2 fails with `model.replyFiltered`; not counted. |
| AC-18, R7 | same | `malformed-reply-accruals-2-3`: step 2 fails with `model.answerInvalid`; no `TOOL_CALL` event for call 3. |
| AC-19, R4, R7 | same | `figure-in-tool-call-accruals-2-3`: one `TOOL_CALL` event `FAILED`; step 2 `FAILED`; no journal line and no proposal from call 3. |
| AC-22, AD-07, G7 | same | `SCRIPTED` = `true`, mock with `server-error-accruals-2-2`: storyline outcome from the stored responses; `mock.answers` and `mock.lookups` empty. |
| AC-30 | `test/adapters/model/failure-texts.test.ts` | Hub stand-in answers 429, 400 input filter, 200 `content_filter`, malformed arguments, 502; unused address; the 15 s timeout key; plus the five start keys: each gives its own key, all keys distinct, each key has a `#YMSG` comment in `i18n.properties`; 502 renders "The model call failed (502), ..."; no rendered text matches `/SAP|AI Core|\bhub\b|mock|simulat/i`. |
| AC-23, intent 11 | `test/mock-model/model-access.test.ts` | `GET` with `Accept: text/html` on `/`, the completion path, a lookup path and `/console`: content type `application/json`, body parses as JSON with `error`, no `<html`. |
| AC-24, R4, R8, intent 11 | `test/mock-model/no-identity.test.ts` | Scan of `model-data.json`, `scenarios.json`, all answers and lookups of the AC-9 to AC-19 tests and captured `mock-model` log lines: no match of `FORBIDDEN_IDENTITY`; no log line holds a request body; no model content holds a `FORBIDDEN_FIGURES` value or a date, except `48000.00` in the `FIGURE_IN_TOOL_CALL` answer. |
| AC-3 | `test/mock-model/no-identity.test.ts` | The imports of `mock-model/*.ts` are `node:*`, `@sap/cds`, `zod` and local files only; none from `@sap-ai-sdk`, `srv/`, `test/`. |
| AC-25, TEST-04 | `test/mock-model/no-identity.test.ts` | `git grep -n -E "https?://" -- test` (run with `execFileSync`) prints only `127.0.0.1` or `localhost` addresses. |

## UI elements (UI work only)

None. No screen is built (FD-01 to FD-18 not applicable).

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | Status for a known deployment asked from another resource group, and for an unknown deployment on the completion path (AC-10, AC-29). [S1] documents 404 for `deployment.get` but not the cross-group case, and [S2] documents no 404 for `/completion`. | (a) 404 in both cases, and the readiness check tells AC-9 from AC-10 by a second lookup `GET /v2/admin/resourceGroups/{rg}` (documented 404). Recommended. (b) 404, and the readiness check reads a cause code from the mock's error body: works only against the mock. (c) 403 for a resource group not allowed: no source documents it. |  (a) 404, plus a resource-group lookup so the check tells AC-9 from AC-10 (user, 2026-12-06) |
| 2 | Status for a completion request without `AI-Resource-Group` (AC-11). [S2] marks the header optional on `/completion`; no source documents a refusal. | (a) 400, as the documented answer for a missing required header on the lookup ([S1]). Recommended. (b) Treat a missing header as group `default` and answer normally: contradicts AC-11 (spec change). |  (a) 400 (user, 2026-12-06) |
| 3 | Statuses for the armed server error and rate limit (AC-13, AC-14). No source names them for the completion API; [S3] names the conditions only. | (a) 500 and 429 (HTTP standard meanings), recorded in the AC-29 table as "HTTP standard; condition named by [S3]". Recommended. (b) Wait until the user finds a hub source; AC-13 and AC-14 stay open. |  (a) 500 and 429, recorded as HTTP standard, not hub-specific (user, 2026-12-06) |
| 4 | AC-16 needs its own "request was blocked" text, but the F-10 test `rejects a prompt blocked by the input filter as filtered (F-10 AC-10, R7)` expects `model.replyFiltered`. AC-2 allows only F-10 AC-32 tests to change. | (a) Change that test's expected key to `model.requestBlocked` and amend AC-2 to name it. Recommended. (b) Keep one key for both filters: contradicts AC-16 and AC-30. |  (a) amend the F-10 input-filter test to `model.requestBlocked`; AC-2 amended (user, 2026-12-06) |
| 5 | The mock now refuses completions without a resource group, for an unknown deployment or an unserved model (scope, AC-11). The F-10 tests in `test/mock-model/server.test.ts` send storyline requests for deployment `dstandin0001` and model `stand-in-model` without the header, and the recording proxy drops the header. | (a) Change only the request helpers of that test file and the shared helpers (task 2); no F-10 assertion changes; amend AC-2 to name them. Recommended. (b) Check deployment, group and model only in the lookups, not on completion: contradicts the scope and AC-11. |  (a) change only the F-10 request helpers; AC-2 amended (user, 2026-12-06) |
| 6 | Readiness against a real hub. With a service binding and no mock address, the check would need an authenticated client for the AI Core API (`@sap-ai-sdk/ai-api`, installed only as a transitive dependency); AC-3 forbids a new dependency. | (a) Run the readiness check only when a model service address (`mockServiceUrl`) is configured; with a binding the start proceeds as in F-10, and a wrong deployment fails step 1 with "The model call failed (404)". Narrows the scope sentence "starting a run first asks the model service"; record it in the spec. Recommended. (b) Add `@sap-ai-sdk/ai-api` 2.19.1 as a direct dependency and check with `DeploymentApi` and `ScenarioApi` against binding or address: new dependency, AC-3 changes. |  (a) the check runs only when a mock service address is configured; spec scope narrowed (user, 2026-12-06) |
| 7 | F-10 is not yet merged into `main`; AC-3 and AC-31 compare against `main`. | (a) Merge F-10 into `main` before opening `feature/20261206_02_realistic-mock-model`. Recommended. (b) Branch from the F-10 branch and read AC-3 against the F-10 head instead of `main` (spec change). |  (a) the user merges F-10 into `main` first; F-11 opens `feature/20261206_02_realistic-mock-model` from `main` (user, 2026-12-06) |

## Verification

```
npx jest test/mock-model
npx jest test/adapters/model
npx jest test/orchestrator/mock-readiness.test.ts test/orchestrator/mock-failures.test.ts test/orchestrator/mock-latency-run.test.ts test/orchestrator/mock-model-run.test.ts
npm test
npm run lint
git diff main --stat -- tools/lint
git diff main -- package.json
git grep -n -E "https?://" -- test
git grep -n -i -E "\bsap\b|joule" -- mock-model
git log main..HEAD --format=%s
```

Plus the recorded local run in `docs/work/F-11/local-run.md` (AC-5, AC-26).

## Tests written

<Filled in by test-author.>
