---
id: F-10
branch: feature/20261206_01_genai-hub-adapter
parallel-safe: no
---

# Plan for F-10

## Approach

F-10 adds a second implementation of the F-05 `ModelPort` (architecture 5.4, AD-15). It lives in `srv/adapters/model/`, the only folder that may import the AI SDK (SRV-10). Agents, tools, the agent loop and `model-calls.ts` keep their behaviour (F-05 decision 3). The 15-second cancel, the prompt-hash log, the usage count, schema validation of tool inputs (R4) and the number check (R13) already sit in `srv/orchestrator/model-calls.ts` and `agent-loop.ts`, so the live path gets them unchanged. The pattern is the F-03 bank adapter: an adapter that reaches a remote service, configuration from `cds.env.requires`, tests against a local HTTP stand-in on 127.0.0.1 (`test/helpers/http-stand-in.ts`), here pointed at by a destination object passed to the SDK client. F-10 also adds a recording procedure. It is a `ModelPort` decorator in the orchestrator that wraps the live adapter, times and keeps every call, and checks the storyline outcome with a pure function in `srv/policy/`. It writes stored responses only when that outcome holds. The same procedure, without writing, gives the run reports for the T3 spike.

Findings that shape the plan (checked in the repository):

- **Run start refuses everything but `true`.** `srv/orchestrator/run-start.ts` line 121 refuses unless `SCRIPTED` is `true` and always binds `bindModelPort(true, …)`. The F-05 test `test/orchestrator/run-start.test.ts` (F-05 AC-33) asserts this refusal for `false` and a message that says "set to true". F-10 makes `false` valid (Q4), so that F-05 test must change. AC-2 does not list this change: see decision 2.
- **Token counts are fixed at 0 in two places.** `ReplayModelAdapter` returns 0/0 (`replay.adapter.ts` lines 111, 119). The F-05 tests `test/adapters/model/replay-adapter.test.ts` (lines 50 to 56, 119 to 122) and `test/orchestrator/storyline-run.test.ts` (lines 203 to 209) assert placeholders and 0 tokens. AC-17 and AC-20 allow changing them.
- **The prompt hash is private.** `promptHash` in `model-calls.ts` is not exported. The recorder needs the same hash per call, so the two hash computations are exported from `model-calls.ts`. `srv/adapters/model/` may not import the orchestrator, so the recorder sits in `srv/orchestrator/`.
- **No credential field may appear in code (AC-4).** The grep forbids `clientsecret`, `serviceurls` and `AICORE_SERVICE_KEY` outside `docs/`. The adapter therefore never builds a destination from credentials. In live use the SDK finds the `aicore` binding itself. The user runs the command under `cds bind --exec --profile hybrid`, which exports the binding of the local hybrid profile to the child process. CAP maps the same binding to `cds.env.requires.generativeAiHub.credentials` through `vcap.label`, and the service only checks that it is present (AC-15). It never reads its fields. In tests the adapter gets a destination `{ url: <stand-in> }`, so the SDK fetches no token.
- **Hand-written and recorded stored responses must coexist for a while.** Until the user's recording run (task 10), the file still holds the F-05 placeholders, and the service must keep loading. The stored-response schema accepts both forms. AC-17 is enforced on the file content by a test, not by the schema.
- **The model view of the tools already holds references and texts only** (`list-uninvoiced-receipts.tool.ts` line 22, `list-closing-tasks.tool.ts` line 19). AC-14 needs no change to the tools. If the test finds otherwise, that is a finding for the main session, not a silent tool change.

## Contract change

### CDS model and service definitions

None. No entity, element, enum value or action changes. `ModelUsageStats` (`run`, `consumer`, `calls`, `inputTokens`, `outputTokens`) is used as it is. The `Settings` seed is unchanged (`SCRIPTED` = `"true"`).

### `ModelPort` (`srv/ports/model.port.ts`)

Unchanged. Only the header comment that says "a live adapter arrives with F-10" is updated.

### `package.json`

- `dependencies`: `"@sap-ai-sdk/orchestration": "^<current major.minor.patch>"`. This is the current release line, pinned with a caret like the other entries (Q1, approved 2026-12-06; BTP-05). The developer reads the version with `npm view @sap-ai-sdk/orchestration version`. `package-lock.json` is committed (BTP-09). No other dependency.
- `cds.requires`: one new entry. It holds no credentials and no deployment ID:

```json
"generativeAiHub": {
  "vcap": { "label": "aicore" },
  "resourceGroup": "default"
}
```

  `deploymentId` (orchestration deployment) and `modelName` are set by the user outside the repository, in the `[hybrid]` profile of their local `.cdsrc-private.json` (Q2, Q3). The binding is created by `cds bind generativeAiHub --to <ai-core-instance>:<key> --profile hybrid`. Neither file is read by Claude.
- `scripts`: `"record:storyline": "tsx srv/orchestrator/record-storyline.ts"`.

### Setting `SCRIPTED` (Q4)

Valid values: `true` and `false` only. Any other value, a missing value or an empty value refuses the start with 400.

| Value | Hub configuration | Result |
|---|---|---|
| `true` | any | Replay adapter. The live adapter is not constructed and never called (AC-16). |
| `false` | `credentials` present, `deploymentId` and `modelName` set | Live adapter (AC-5). |
| `false` | any of the three missing | 400 `model.hubNotConfigured` naming the missing parts; nothing is written (AC-15). |
| other | none | 400 `setting.scriptedInvalid`; nothing is written. |

### Stored responses (`srv/adapters/model/storyline-responses.json`)

Each entry has exactly one of two forms. Keys (`consumer`, `stepSeqNo`, `callNo`) stay unique, and each entry holds exactly one of `selection` and `phrasing`, as in F-05.

```jsonc
// recorded (F-10 onward)
{ "consumer": "ACCRUALS", "stepSeqNo": 2, "callNo": 3,
  "recording": { "model": "<model name as configured>", "recordedOn": "YYYY-MM-DD" },
  "promptHash": "<64 lower-case hex>",
  "inputTokens": 1234, "outputTokens": 56,          // integers > 0
  "selection": { "kind": "TOOL_CALLS", "calls": [ … ] } }
// hand-written (F-05 form, still accepted, tokens count as 0)
{ "consumer": "…", "stepSeqNo": 1, "callNo": 1, "placeholder": "…", "selection": { … } }
```

Replay returns `inputTokens`/`outputTokens` of the entry, always, whatever the prompt hash (Q10). The F-05 placeholder form returns 0/0.

### Live adapter request (architecture 5.4, 10; Q2, Q5, Q9)

- Orchestration deployment `deploymentId` in `resourceGroup`. LLM module: `modelName`, parameters `temperature: 0`.
- Input filtering and output filtering switched on with the service's default thresholds (Q9).
- Tool selection: a system message with the agent task, then the transcript. `TOOL_CALLS` entries become assistant tool calls with deterministic IDs (`call_<entry>_<n>`). `TOOL_RESULT` entries become tool messages with JSON of the model view. Tools are given as `function` tools with `name`, `description`, `parameters` = the `inputSchema` (without its `$schema` key) and `strict: true`.
- Phrasing: the instruction and the placeholder names only. No values, no tools.
- The `AbortSignal` is passed to the SDK call. No retry (Q5). The SDK's own retry, if any, stays off.

### Live adapter answer and failures (R7, F-05 decisions 6, 10)

| Hub answer | Adapter result |
|---|---|
| Tool calls with arguments that parse as JSON | `{ kind: 'TOOL_CALLS', calls }`, tokens from the hub's `usage` |
| No tool calls, finish reason stop | `{ kind: 'FINAL' }` (selection) or the text (phrasing) |
| HTTP error or network error | reject `{ text: { key: 'model.callFailed', args: [<HTTP status or "network">] } }` |
| Input or output filter blocked | reject `{ text: { key: 'model.replyFiltered', args: [] } }` |
| Arguments that are not JSON, or neither tool calls nor a final result | reject `{ text: { key: 'model.answerInvalid', args: [] } }` |
| Abort (15 s, raised by `model-calls.ts`) | the existing `model.timeout` |

Any rejection leaves the usage count unchanged, because `model-calls.ts` counts only resolved responses.

### Texts (`srv/_i18n/i18n.properties`)

| Key | Change |
|---|---|
| `setting.scriptedRequired` | removed (replaced) |
| `setting.scriptedInvalid` | new `#YMSG`: the setting SCRIPTED has an invalid value; set it to true or false in Demo Administration |
| `model.hubNotConfigured` | new `#YMSG` with `{0}`: a live run cannot start because the generative AI hub is not configured; missing: {0}; set SCRIPTED to true or configure the hub |
| `model.replyFiltered` | new `#YMSG`: the content filter of the generative AI hub blocked the model request or reply, so the step stopped (R7) |

The argument of `model.hubNotConfigured` is a list of fixed configuration names: `binding generativeAiHub`, `deploymentId`, `modelName`.

## Tasks

| # | Owner | Task | Files | Covers |
|---|---|---|---|---|
| 1 | backend-developer | Contract: add the pinned dependency, the `generativeAiHub` requires entry and the `record:storyline` script. Run `npm install` and commit the lock file. Add the three new text keys and remove `setting.scriptedRequired`. | `package.json`, `package-lock.json`, `srv/_i18n/i18n.properties` | AC-3, AC-4 |
| 2 | test-author | Hub stand-in helper. It is an HTTP stand-in that speaks the orchestration completion API as the SDK expects it: the developer checks the request and response types in `node_modules/@sap-ai-sdk/orchestration` after task 1. It answers from a list of replies with given token counts. It can turn stored responses into hub replies. It can fail one given call with HTTP 500, hang, or report a filter block. It records every request (path and body). | `test/helpers/hub-stand-in.ts` | AC-5 to AC-14, AC-22, AC-23, AC-24 |
| 3 | test-author | Write the failing tests of "Tests to write first". Change the F-05 tests named in the findings: placeholder marker and 0 tokens (AC-17, AC-20), and the `false` case of F-05 AC-33 once decision 2 is answered. | see the table below | AC-2, AC-5 to AC-24 |
| 4 | backend-developer | Stored-response schema with both forms. Replay returns stored tokens (Q10). | `srv/adapters/model/replay.adapter.ts` | AC-17, AC-20, AC-21 |
| 5 | backend-developer | Live adapter: request mapping, answer mapping and failure mapping as in the contract. Constructor `(config: { deploymentId; resourceGroup; modelName }, destination?: { url: string })`. No logging of prompts or replies. | `srv/adapters/model/orchestration.adapter.ts` | AC-5, AC-6, AC-8 to AC-14, AC-24 |
| 6 | backend-developer | Binding. `ModelAdapters.live` becomes a factory `() => ModelPort` called only when `SCRIPTED` = `false`. `bindModelPort(scripted, adapters)` keeps its signature. `hubConfiguration()` reads `cds.env.requires.generativeAiHub`: credentials present (not their fields), `deploymentId`, `modelName`. It returns the config or the missing names. `startRun` validates `SCRIPTED` (`true`/`false`) and refuses before anything is written. The `StartOptions.modelAdapters` seam stays for tests. | `srv/adapters/model/index.ts`, `srv/orchestrator/hub-config.ts` (new), `srv/orchestrator/run-start.ts` | AC-5, AC-15, AC-16 |
| 7 | backend-developer | Export the two prompt-hash computations (`selectionPromptHash`, `phrasingPromptHash`) from `model-calls.ts` and use them in `logCall`. Behaviour and log text are unchanged. | `srv/orchestrator/model-calls.ts` | AC-23, AC-24 |
| 8 | backend-developer | Recording procedure. (a) `srv/orchestrator/storyline-outcome.ts`: a pure check of the storyline outcome. Input: a snapshot of step statuses, posted documents with receipt and amount, proposals, `postingsAuto`, `blockersNow` and run status. Output: the list of deviations, empty when the outcome holds. (b) `srv/orchestrator/storyline-recording.ts`: `recordStoryline({ live, now, outputFile?, write })`. It wraps the live port in a recorder that keeps key, kind, prompt hash, tokens, latency, returned value or failure. It starts the run as `controller` with `SCRIPTED` = `false` and awaits `settled`. It measures the time to the first decision point, reads the snapshot and calls the check. With `write` and no deviation it replaces the entries of `CLOSING_ADVISOR`/`ACCRUALS` in the stored responses (other entries kept). Otherwise it leaves the file untouched. It always returns a run report: outcome, deviations, elapsed time, and per call the key, tool calls in the iteration, raw tool inputs, latency and tokens. (c) `srv/orchestrator/record-storyline.ts`: the command line entry. It deploys the model and seed to in-memory SQLite, uses the fixed clock 2026-10-31T10:00:00Z, builds the live adapter from `hubConfiguration()`, runs `recordStoryline`, writes the report to `--report <file>`, writes stored responses only with `--write`, and exits with 1 when the outcome fails. | `srv/orchestrator/storyline-outcome.ts`, `srv/orchestrator/storyline-recording.ts`, `srv/orchestrator/record-storyline.ts` | AC-22, AC-23, AC-25, AC-26 |
| 9 | backend-developer | Procedure document for the user: binding, local configuration (`deploymentId`, `modelName`), the spike commands (3 runs without `--write`) and the recording command. Exact commands: `npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-10/spike/run-<n>.json`, and the same with `--write` for the recording. It also states what to send back and how to check the replay afterwards (`npx jest test/orchestrator/storyline-run test/adapters/model`). | `docs/work/F-10/recording-procedure.md` | AC-25, AC-26 |
| 10 | user | Run the 3 spike runs, each on a freshly loaded seed (the command does this), and then one recording run with `--write`. Keep the console output and the reports. Claude never reads the binding or `.cdsrc-private.json`. If the model does not batch tool calls and the step fails at 8 iterations, no recording is kept (Q6). Report back to the main session. | `docs/work/F-10/spike/run-1.json` to `run-3.json`, recording report, `srv/adapters/model/storyline-responses.json` (written by the command) | AC-17, AC-18, AC-25, AC-26 |
| 11 | backend-developer | T3 spike result from the three reports. It covers tool calls per iteration, schema adherence (extra fields such as amounts), final result, the same tool sequence across the 3 runs, latency per call and per step against architecture 12, whether 8 iterations were enough (Q6), the model used, and a written recommendation on LangGraph JS (Q8). If T3 is a blocker, the result says so and the stored responses stay as they are. | `docs/work/F-10/t3-spike.md` | AC-26 |
| 12 | spec-verifier | Verification: run `npm run lint`, `npm test`, the greps of AC-3 and AC-4, `git diff main --stat -- tools/lint` and `git log main..HEAD --format=%s`. Copy the user's command, output and elapsed time for AC-25 into `verification.md`. Set the F-10 row in `docs/work/STATUS.md` to `Done`. | `docs/work/F-10/verification.md`, `docs/work/STATUS.md` | AC-1, AC-2, AC-3, AC-4, AC-25, AC-27 |

Order: 1, then 2 and 3 (tests fail), then 4 to 8 (tests pass except the AC-17/AC-18 content tests), then 9, then 10 (user), then 11 and 12. Task 3's content tests for AC-17 and AC-18 stay red until task 10 has written a recording. This is expected and is stated in the hand-over to the user.

## Tests to write first

Every test name ends with `(F-10 AC-n)` and the rule ID where one applies (TEST-03). No test reaches a live hub (TEST-04). The stand-in is the destination given to the adapter.

| Criterion or rule | Test file | What the test asserts |
|---|---|---|
| AC-5 | `test/orchestrator/live-run.test.ts` | `SCRIPTED` = `false`, live adapter on the stand-in fed with the stored responses as hub replies, replay adapter = `throwingModel()`: the storyline outcome holds and the replay double has 0 calls. |
| AC-6, R8 | `test/adapters/model/orchestration-adapter.test.ts` | Each recorded request: the path holds the configured deployment ID. The body has the configured model, `temperature` 0, input and output filtering present, and for accruals the three tool names with their JSON schemas and `strict: true`. A phrasing request holds the placeholder names but neither `48,200.00` nor `25,000.00`. |
| AC-7 | `test/orchestrator/live-run.test.ts` | Every reply 1,200/85 tokens. `ModelUsageStats` per consumer: `inputTokens` = calls × 1,200, `outputTokens` = calls × 85 (`ACCRUALS` 4 calls gives 4,800 and 340). |
| AC-8, R7 | `test/orchestrator/live-failures.test.ts` | Accruals call 2 gets HTTP 500. Step 2 `FAILED` with a plain activity entry. No posting or proposal. No trace event for the call. The stand-in received exactly one request for that call (no retry, Q5). The replay double is not called. Usage is unchanged by the failed call. Step 1 `DONE`, run `FAILED`. |
| AC-9, R7 | `test/orchestrator/live-failures.test.ts` | With fake timers and a hanging closing advisor call 1, the call is aborted at 15 s and step 1 is `FAILED` with the timeout entry. There is no trace event and no usage row for it. |
| AC-10, R7 | `test/orchestrator/live-failures.test.ts` | An output-filter block on accruals call 1 makes step 2 `FAILED` with the filter text. The stand-in received no further accruals request. Nothing is posted. |
| AC-11, R7 | `test/orchestrator/live-failures.test.ts` | Malformed JSON arguments on accruals call 1 make step 2 `FAILED` with `model.answerInvalid`. There is no `TOOL_CALL` event for the reply and nothing is posted. |
| AC-12, R4 | `test/orchestrator/live-failures.test.ts` | Three cases (amount, account `51000000`, date 2026-10-31 added to `requestPosting` input on call 3): one `TOOL_CALL` `FAILED`, step 2 `FAILED`, no journal line or proposal from that call. |
| AC-13, R4, R13 | `test/adapters/model/orchestration-adapter.test.ts` | `callPhrasing` through the live adapter: "{amount} EUR is above {limit} EUR" gives "48,200.00 EUR is above 25,000.00 EUR". "48,300.00 EUR is above the limit" rejects with `model.numberCheckFailed`. No request body holds `48,200.00` or `25,000.00`. |
| AC-14, R8 | `test/orchestrator/live-run.test.ts` | The serialised requests of the AC-5 run hold no snapshot part, no `\S+@\S+`, no run ID, no UUID, no `2026-10-31T` and no idempotency key. The only person names are seed owner names. |
| AC-15 | `test/orchestrator/run-start.test.ts` | `SCRIPTED` = `false`, no `generativeAiHub` credentials, deployment or model: the start is refused with 400. The message names the missing parts. Runs, plan steps and trace events are unchanged. Also `maybe`, empty and missing values are refused with `setting.scriptedInvalid` (replaces the `false` case of F-05 AC-33, decision 2). |
| AC-16, AD-07 | `test/orchestrator/run-start.test.ts` | `SCRIPTED` = `true` with a live factory that throws when called or used: the storyline outcome holds and the factory is never called. |
| AC-17 | `test/adapters/model/replay-adapter.test.ts` | `git grep "Hand-written for F-05"` is empty. Each entry for steps 1 and 2 has a unique key, `inputTokens` > 0 and `outputTokens` > 0, a 64-hex `promptHash`, and `recording.model` and `recording.recordedOn`. This replaces the F-05 placeholder test. It is red until task 10. |
| AC-18, R4 | `test/adapters/model/replay-adapter.test.ts` | The `selection`/`phrasing` content of every entry holds none of the listed amounts, accounts or company codes and no date (scope per decision 1). Tool inputs hold only `materialDocument` values from `5000002001` to `5000002008`. F-05 AC-23 and AC-24 still pass. |
| AC-19, R1 | `test/orchestrator/storyline-run.test.ts` | Recorded replay: outcome within 15 s, `4500001001` at 25,000.00 is posted without approval, 48,200.00 is held. After approval, `0100000008`, 8 postings, 7 automatic. |
| AC-20 | `test/orchestrator/storyline-run.test.ts`, `test/adapters/model/replay-adapter.test.ts` | Usage per consumer: `calls` = entries consumed, tokens = sums of their stored counts, each > 0. This replaces the 0-token assertions of F-05 AC-32. A replay returns the stored tokens of the entry, also with a differing prompt hash (Q10). |
| AC-21, R7 | `test/orchestrator/storyline-run.test.ts` | Stored responses minus accruals call 3: step 2 `FAILED` with an entry naming the missing response. No other adapter is called and nothing is posted. Usage has neither a call nor tokens for the missing call. |
| AC-22 | `test/orchestrator/storyline-recording.test.ts` | Recording against a stand-in that fails accruals: the output file (a temp copy) is byte-identical and the report states that the outcome was not reached. |
| AC-23 | `test/orchestrator/storyline-recording.test.ts` | Recording against a stand-in that reaches the outcome: the entries are written for exactly the calls made, with the stand-in tokens, a prompt hash per call that equals the logged hash, and the recording marker. A `ReplayModelAdapter` on the written file gives the storyline outcome. |
| AC-22, AC-23 | `test/orchestrator/storyline-outcome.test.ts` | The pure check returns no deviation for the F-05 AC-6 snapshot and one deviation per changed value (for example `postingsAuto` 6, or a missing `OVER_LIMIT` proposal). |
| AC-24 | `test/orchestrator/live-run.test.ts` | With log capture, there is one log entry per live call with consumer, step, call number and prompt hash. No log line holds the destination's test bearer token, the task text or a tool schema. |

## UI elements (UI work only)

None. No screen is built (FD-01 to FD-18 do not apply).

## Decisions needed

| # | Decision | Options | Answer |
|---|---|---|---|
| 1 | AC-17 asks for a marker with the recording date in each stored response, and AC-18 says no stored response contains a date. Both cannot hold for the whole entry. | (a) AC-18 is checked on the response content only (`selection`, `phrasing`); the marker `recording.recordedOn` is exempt. (b) The marker holds no date in the entry; the date goes into one file-level field. (c) Amend the spec otherwise. Recommended: (a). | (a), user 2026-12-06: AC-18 checked on `selection` and `phrasing` content only; `recording.recordedOn` exempt. Spec AC-18 amended. |
| 2 | The F-05 test of AC-33 refuses `SCRIPTED` = `false` with "set it to true". F-10 makes `false` valid (Q4), but AC-2 allows changes to F-05 tests only for AC-17 and AC-20. | (a) Amend AC-2: the F-05 AC-33 test drops the `false` case, and its message becomes "true or false" (key `setting.scriptedInvalid`). (b) Keep the old key and text for invalid values and change only the `false` case. Recommended: (a). | (a), user 2026-12-06: F-05 AC-33 test drops the `false` case; key `setting.scriptedInvalid` ("true or false") replaces `setting.scriptedRequired`. Spec AC-2 amended. |
| 3 | How the live service gets the credentials. AC-4 forbids `clientsecret` and `serviceurls` in code, so the adapter cannot build a destination from the binding itself. | (a) The SDK reads the `aicore` binding itself. The user runs every live command under `npx cds bind --exec --profile hybrid -- …`, and CAP maps the binding to `cds.env.requires.generativeAiHub` (`vcap.label: aicore`) only to check that it is present. (b) Another way chosen by the user. Recommended: (a). | (a), user 2026-12-06: the SDK reads the `aicore` binding; live commands run under `npx cds bind --exec --profile hybrid -- …`; the service checks presence only. |
| 4 | Where `deploymentId` and `modelName` live. They are not secrets, but they belong to the tenant. | (a) The user sets them in the `[hybrid]` profile of their own `.cdsrc-private.json` (not committed, never read by Claude). (b) Commit them in a `[hybrid]` section of `package.json`, which fixes the model in the repository. Recommended: (a). | (a), user 2026-12-06: `[hybrid]` profile of the user's own `.cdsrc-private.json`; never committed, never read by Claude. |
| 5 | New script and folder placement not named by the specifications. The command line entry `srv/orchestrator/record-storyline.ts` is run by `tsx`, which is already a dev dependency, through the new npm script `record:storyline`. Spike reports go to `docs/work/F-10/spike/`. | (a) Accept. (b) Put the entry elsewhere (for example a new top-level folder, which `check-files` and the repository map do not list). Recommended: (a). | (a), user 2026-12-06, with one change: the outcome check lives in `srv/orchestrator/storyline-outcome.ts`, not `srv/policy/`. |

## Verification

```
npx jest test/adapters/model test/orchestrator test/policy/storyline-outcome
npm test
npm run lint
git diff main -- package.json
git grep -n "@sap-ai-sdk" -- srv test
git grep -n -i -E "clientsecret|client_secret|serviceurls|AICORE_SERVICE_KEY" -- . ":!docs"
git grep -n "process.env" -- srv
git grep -n "Hand-written for F-05"
git diff main --stat -- tools/lint
git log main..HEAD --format=%s
```

User (task 10), under the local hybrid binding: `npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-10/spike/run-<n>.json` three times, then the same with `--write --report docs/work/F-10/spike/recording.json`.

## Tests written

<Filled in by test-author.>
