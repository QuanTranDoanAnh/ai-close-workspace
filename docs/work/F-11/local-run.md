# F-11 local run against the realistic mock model service (task 9, AC-26)

Performed 2026-12-06/07 on branch `feature/20261206_02_realistic-mock-model` at commit `98a7c69`, Git Bash on Windows 11. No binding, no credentials, no hybrid profile; `.env`, `default-env.json` and `.cdsrc-private.json` were not read. No code, test, specification or configuration file was changed. Evidence for AC-26, and by hand for AC-4, AC-5, AC-6, AC-8, AC-9, AC-13 and AC-21.

## Commands

Terminal 1, the mock model service (port 4006, delays on by default), started fresh before each run:

```
npm run mock-model                                          # runs 1, 2 and 4
npm run mock-model -- --scenario server-error-accruals-2-2  # run 3
npm run mock-model -- --scenario no-such-scenario           # AC-21
```

Terminal 2, the server in the `mock-model` profile. `npm run watch:mock-model` (`cds-tsx watch --profile mock-model`) was started once to show that it starts with the mock running; it served on `http://localhost:4004` without an error and was stopped after 40 s (`timeout 40`). No service exposes an action that starts a run, so the runs themselves used the REPL route of F-10 (plan decision 10 of F-10), same profile, a new process (and so a freshly loaded in-memory seed) per run:

```
(sleep 30; cat input-default.js; sleep 90) | npx cds-tsx repl --run . --profile mock-model
```

The REPL input (a scratchpad script, not part of the repository) did, in order:

1. read `Settings` `SCRIPTED` and print `cds.env.requires.generativeAiHub` (address, deployment, model, resource group, whether `credentials` is present); for run 4 only, set `deploymentId` to `unknown-deployment` in `cds.env` first;
2. `t0 = Date.now()`, then `require('./srv/orchestrator/run-start').startRun({ companyCode: '1010', fiscalPeriod: '10/2026', goalText: 'Close October for company code 1010 and show me what is blocking', user: { id: 'controller', companyCodes: ['1010', '1710'] } })`;
3. every 100 ms until `settled` resolved: look for a `PENDING` proposal of 48,200.00 for the run and print the elapsed time from `t0` when it first appears (the first decision point, AC-5);
4. read the run, its plan steps, proposals, `ModelUsageStats`, `FAILED` `AgentActions`, number of `TraceEvents`, and the `sim.JournalEntries` whose `idempotencyKey` starts with the run ID; then `process.exit(0)`.

Every mock was stopped with `taskkill //PID <pid> //F //T` after its run. At the end no `node.exe` ran and ports 4004 and 4006 were free.

The server used the real clock, not the fixed clock of the common preconditions; it affects no checked value.

## Settings and model configuration after start (all runs)

```
F11> SCRIPTED after start {"code":"SCRIPTED","value":"false"}
F11> hub config {"url":"http://localhost:4006","deploymentId":"mock-deployment","modelName":"mock-model","resourceGroup":"default","hasCredentials":false}
```

## Elapsed times

| Run | Mock | `startRun` resolved | 48,200.00 EUR proposal `PENDING` | Agent work settled | Result |
|---|---|---|---|---|---|
| 1 | default, delays on | 4,676 ms | **14,123 ms** | 15,121 ms | storyline outcome |
| 2 | default, delays on, restarted; fresh seed | 2,795 ms | **12,318 ms** | 13,321 ms | storyline outcome, identical to run 1 |
| 3 | `server-error-accruals-2-2`, delays on; fresh seed | 7,773 ms | none (step 2 failed) | 12,998 ms | step 2 `FAILED`, run `FAILED` |
| 4 | default; deployment `unknown-deployment`; fresh seed | refused after 10,013 ms (first call), 32 ms (second call, same process) | n/a | n/a | start refused, status 400 |

Both storyline runs reach the first decision point well under 45 s (AC-5). The time until `startRun` resolves is mostly the first `require` of the TypeScript orchestrator and adapter modules in the fresh REPL process (the mock answered both readiness lookups after 0 ms, and a second refused start in the same process took 32 ms); it is included in the measured times. The model calls account for the rest: the mock's delays on the accruals path to the first decision point are 1,500 + 3,200 + 3,800 = 8,500 ms.

## Run 1: delays on (AC-4, AC-5, AC-8, AC-26)

Server console:

```
F11> startRun resolved ms 4676 run 8d5e4d7b-708d-4f29-9d10-a5a11a4abda1
[model] - model call: agent CLOSING_ADVISOR, step 1, call 1, prompt hash a10f3727dd579e5ef4961319a742b6ab032bb1065c7bcd6b7e7110640a274f47
[model] - model call: agent ACCRUALS, step 2, call 1, prompt hash 47f7353b99076c2d2a3d6246f47d9ac4bd6165bb957dd69b72c118e286a44708
[model] - model call: agent CLOSING_ADVISOR, step 1, call 2, prompt hash 22a3bc088d66b4e4362cab690cb0b615415831f2f413111169c95262005af6ac
[model] - model call: agent ACCRUALS, step 2, call 2, prompt hash f30ba618cbf18d1cfec3838baf5cb6d0d0256d43f937b7eac36a9821bd5aa545
[model] - model call: agent ACCRUALS, step 2, call 3, prompt hash 07d0fae40e412c47de714912b1e9c304a848c4e08fba0b8dfa5244a6b5f4d590
[model] - model call: agent ACCRUALS, step 2, call 4, prompt hash 120d41993e0c93e763a9ab1b24c14b1d4ae73ad3d221e584db898963fc9e02c2
F11> 48,200.00 proposal PENDING at ms 14123
F11> settled at ms 15121
F11> run {"status":"WAITING_FOR_DECISION","postingsAuto":7,"blockersAtStart":5,"blockersNow":6}
F11> step 1 Read closing task list DONE
F11> step 2 Post accruals NEEDS_DECISION
F11> step 3 Reconcile intercompany NOT_STARTED
F11> step 4 Match unapplied cash NOT_STARTED
F11> step 5 Summarise close status NOT_STARTED
F11> proposal {"title":"Accrual for purchase order 4500001008","amount":"48200.00","currency":"EUR","reasonCode":"OVER_LIMIT","isAnomaly":true,"referenceAverage":"16100.00","status":"PENDING"}
F11> usage ACCRUALS 4 8860 467
F11> usage CLOSING_ADVISOR 2 1550 24
F11> document 0100000001 4500001001 25000.00 AGENT_ACCR_01
F11> document 0100000002 4500001002 4800.00 AGENT_ACCR_01
F11> document 0100000003 4500001003 7350.00 AGENT_ACCR_01
F11> document 0100000004 4500001004 9900.00 AGENT_ACCR_01
F11> document 0100000005 4500001005 12750.00 AGENT_ACCR_01
F11> document 0100000006 4500001006 3260.00 AGENT_ACCR_01
F11> document 0100000007 4500001007 18600.00 AGENT_ACCR_01
F11> trace events 29
```

(Document amounts are the sums of the debit lines.) The only warning at start is the known, unrelated `custom action 'reject()' conflicts with method in base class` of `WorkspaceService`.

Mock log (terminal 1, complete):

```
> closeworkspace@0.1.0 mock-model
> tsx mock-model/main.ts

[mock-model] - serving 6 model replies at http://127.0.0.1:4006, scenario none, delays on
[mock-model] - mock model service started at http://127.0.0.1:4006, scenario none, delays on
[mock-model] - GET /v2/lm/deployments/mock-deployment answered 200 after 0 ms
[mock-model] - GET /v2/lm/scenarios/foundation-models/models answered 200 after 0 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/1 after 1200 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/1 after 1500 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/2 after 800 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/2 after 3200 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/3 after 3800 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/4 after 900 ms
```

| Check | Expected | Actual |
|---|---|---|
| Storyline outcome | step 1 `DONE`, step 2 `NEEDS_DECISION`, steps 3 to 5 `NOT_STARTED`, documents `0100000001` to `0100000007` by `AGENT_ACCR_01`, `postingsAuto` 7, `blockersNow` 6, run `WAITING_FOR_DECISION` | as expected |
| R1 | receipt `4500001001` 25,000.00 EUR posted without approval; 48,200.00 EUR held | `0100000001` 25,000.00 posted; proposal 48,200.00 `PENDING`, `OVER_LIMIT`, `isAnomaly` true |
| Every call to the mock, delay per key, each under 15 s (AC-4) | six completions, 1,200 / 1,500 / 800 / 3,200 / 3,800 / 900 ms | as expected (mock log) |
| First decision point (AC-5) | under 45 s | 14.1 s |
| `ModelUsageStats` (AC-8) | `CLOSING_ADVISOR` 2 / 1,550 / 24; `ACCRUALS` 4 / 8,860 / 467 | as expected |

## Run 2: repeated on a freshly loaded seed with a restarted mock (AC-6)

New mock process, new REPL process (fresh in-memory database). Server output identical to run 1 except run ID and times (`startRun` 2,795 ms, proposal `PENDING` at 12,318 ms, settled at 13,321 ms): same run, step, proposal, usage (`ACCRUALS 4 8860 467`, `CLOSING_ADVISOR 2 1550 24`), the same documents `0100000001` to `0100000007` with the same receipts and amounts, 29 trace events.

```
$ diff run1.model.txt run2.model.txt && echo "model call lines identical"
model call lines identical
$ diff <(grep answered mock1.log) <(grep answered mock2.log) && echo "mock answer lines identical"
mock answer lines identical
```

The first diff compares the six `[model] - model call` lines with their prompt hashes (same requests); the second compares every mock log line of the two runs: same key, status and delay per key. Equality of the reply bodies per key is covered by the AC-6 test `gives the second run the same reply body per key` in `test/orchestrator/mock-latency-run.test.ts`; the mock log does not hold bodies (AC-24).

## Run 3: scenario `server-error-accruals-2-2` (AC-13, AC-26)

Server console:

```
F11> startRun resolved ms 7773 run 24d794a4-6067-46cf-a9ea-b0cf5c8b9506
[model] - model call: agent CLOSING_ADVISOR, step 1, call 1, prompt hash a10f3727...a274f47
[model] - model call: agent ACCRUALS, step 2, call 1, prompt hash 47f7353b...a44708
[model] - model call: agent CLOSING_ADVISOR, step 1, call 2, prompt hash 22a3bc08...05af6ac
[model] - model call: agent ACCRUALS, step 2, call 2, prompt hash f30ba618...bd5aa545
[model] [WARN] model call failed with HTTP status 500
[orchestrator] [WARN] model call 2 of ACCRUALS failed: model.callFailed 500
F11> settled at ms 12998
F11> run {"status":"FAILED","postingsAuto":0,"blockersAtStart":5,"blockersNow":5}
F11> step 1 Read closing task list DONE
F11> step 2 Post accruals FAILED
F11> step 3 Reconcile intercompany NOT_STARTED
F11> step 4 Match unapplied cash NOT_STARTED
F11> step 5 Summarise close status NOT_STARTED
F11> usage ACCRUALS 1 820 22
F11> usage CLOSING_ADVISOR 2 1550 24
F11> failed activity The model call failed (500), so the step stopped (R7). Run the step again.
F11> trace events 4
```

No proposal, no journal line for the run. Mock log (complete):

```
> closeworkspace@0.1.0 mock-model
> tsx mock-model/main.ts --scenario server-error-accruals-2-2

[mock-model] - serving 6 model replies at http://127.0.0.1:4006, scenario server-error-accruals-2-2, delays on
[mock-model] - mock model service started at http://127.0.0.1:4006, scenario server-error-accruals-2-2, delays on
[mock-model] - GET /v2/lm/deployments/mock-deployment answered 200 after 0 ms
[mock-model] - GET /v2/lm/scenarios/foundation-models/models answered 200 after 0 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/1 after 1200 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/1 after 1500 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/2 after 800 ms
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 500 for ACCRUALS/2/2 after 3200 ms
```

| Check | Expected | Actual |
|---|---|---|
| One request for `ACCRUALS/2/2`, no retry | exactly one, 500 | one line, 500 |
| Step 1 | `DONE` | `DONE` |
| Step 2 | `FAILED` with a plain-language entry | `FAILED`, "The model call failed (500), so the step stopped (R7). Run the step again." |
| `ModelUsageStats` `ACCRUALS` | call 1 only: 1 / 820 / 22 | 1 / 820 / 22 |
| Run | `FAILED` (no other step left a proposal `PENDING`) | `FAILED` |
| Nothing posted or proposed | 0 postings, no proposal | `postingsAuto` 0, no proposal, no journal line |

## Run 4: deployment `unknown-deployment` (AC-9 by hand)

Default mock; `cds.env.requires.generativeAiHub.deploymentId` set to `unknown-deployment` in the REPL before the start.

```
F11> hub config {"url":"http://localhost:4006","deploymentId":"unknown-deployment","modelName":"mock-model","resourceGroup":"default","hasCredentials":false}
[model] [WARN] model readiness check refused the start with status 400 (model.deploymentNotFound)
F11> start refused after ms 10013 status 400 message The model service has no deployment unknown-deployment, so the run did not start. Check the configured deployment and start the run again.
F11> rows {"runs":2,"steps":10,"events":10,"usage":0,"journal":0}
[model] [WARN] model readiness check refused the start with status 400 (model.deploymentNotFound)
F11> second start refused after ms 32 status 400
```

Mock log:

```
[mock-model] - GET /v2/lm/deployments/unknown-deployment answered 404 after 0 ms
[mock-model] - GET /v2/admin/resourceGroups/default answered 200 after 0 ms
[mock-model] - GET /v2/lm/deployments/unknown-deployment answered 404 after 0 ms
[mock-model] - GET /v2/admin/resourceGroups/default answered 200 after 0 ms
```

The row counts equal the seed (`db/data/closeworkspace-Runs.csv` 2 rows, `-PlanSteps.csv` 10, `-TraceEvents.csv` 10; no usage row, no journal line of a run): no run, plan step, trace event, usage row or posting was created. The mock received no completion request.

Note on the REPL route: a first attempt of this run read the row counts right after the refusal without clearing `cds.context` and got `no such table: closeworkspace_Runs`. In the REPL `cds.context` is one shared global, so the query ran on the transaction the refused start had rolled back. Clearing `cds.context` before reading (as above) fixed it. This comes from the REPL harness, not the product: the server handles each request in its own context, and the AC-9 test reads the same counts after a refusal.

## Scenario `no-such-scenario` (AC-21)

```
$ npm run mock-model -- --scenario no-such-scenario; echo "exit code $?"

> closeworkspace@0.1.0 mock-model
> tsx mock-model/main.ts --scenario no-such-scenario

[mock-model] - mock model service could not start: The scenario no-such-scenario is not in D:\programming-new\fpt-ai-finance-close-workspace\mock-model\scenarios.json. Known scenarios: server-error-accruals-2-2, rate-limit-advisor-1-1, slow-reply-advisor-1-1, input-filter-accruals-2-1, output-filter-accruals-2-1, malformed-reply-accruals-2-3, figure-in-tool-call-accruals-2-3.
exit code 1
```

The mock did not start (port 4006 stayed free) and ended with exit code 1.

## Identity scan of the logs

The mock logs hold method, path, status, request key and delay only: no request or answer bodies. They contain no SAP or Joule identity, e-mail address, password or secret. The only `@` is in npm's script banner `closeworkspace@0.1.0`, which npm prints, not the mock.

## Result

AC-26 met: with no binding and no credentials, the delayed run reached the storyline outcome, with the 48,200.00 EUR proposal `PENDING` after 14.1 s (run 1) and 12.3 s (run 2), both under 45 s, and the AC-8 token counts. The run with `server-error-accruals-2-2` ended step 2 `FAILED` with a plain-language entry and the run `FAILED`. Supporting evidence: AC-4 and AC-5 (run 1), AC-6 (runs 1 and 2), AC-9 (run 4), AC-13 (run 3), AC-21 (`no-such-scenario`).
