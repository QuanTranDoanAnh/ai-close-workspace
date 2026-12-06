# F-10 local run against the mock model service (task 19, AC-34)

Performed 2026-12-06 on branch `feature/20261206_01_genai-hub-adapter` at commit `efb4f96`, Git Bash on Windows 11. No binding, no credentials, no hybrid profile; `.env`, `default-env.json` and `.cdsrc-private.json` were not read. No code, test, specification or configuration file was changed.

## Commands

Terminal 1, the mock model service (port 4006):

```
npm run mock-model
```

Terminal 2, the server in the `mock-model` profile with the REPL route of F-06 (plan decision 10). Stdin was piped from a file holding one REPL line (a scratchpad script, not part of the repository):

```
(sleep 25; cat repl-input.js; sleep 240) | npx cds-tsx repl --run . --profile mock-model
```

The REPL line did, in order:

1. `SELECT.one.from('closeworkspace.Settings').where({ code: 'SCRIPTED' })`;
2. print `cds.env.requires.generativeAiHub` (URL, deployment, model, whether `credentials` is present);
3. `require('./srv/orchestrator/run-start').startRun({ companyCode: '1010', fiscalPeriod: '10/2026', goalText: 'Close October for company code 1010 and show me what is blocking', user: { id: 'controller', companyCodes: ['1010', '1710'] } })`, then `await settled`;
4. read the run, its plan steps, its proposals, its `ModelUsageStats` and the `sim.JournalEntries` of 1010, 10/2026 with document numbers `01000000*`;
5. wait until the mock no longer answered, then start a second run with the same input (AC-32 by hand) and read the same values.

Between steps 4 and 5 the mock was stopped (`taskkill //PID <mock pid> //F`). The REPL process ended itself after step 5 (`process.exit(0)`). Afterwards no `node.exe` ran and port 4006 was free.

The server used the real clock, not the fixed clock of the common preconditions; it affects no checked value.

## Server start (terminal 2, relevant lines)

```
Welcome to cds repl v10.2.2
[cds] - bootstrapping from { file: 'srv\\server.ts' }
[cds] - connect to db > sqlite { url: ':memory:' }
/> successfully deployed to in-memory database.
[cds] - using auth strategy { kind: 'mocked', ... }
[cds] - serving DemoAdminService { at: [ '/odata/v4/demo-admin' ], ... }
[cds] - serving GovernanceService { at: [ '/odata/v4/governance' ], ... }
[cds] - serving WorkspaceService { at: [ '/odata/v4/workspace' ], ... }
[orchestrator] - setting SCRIPTED set to false from profile value closeworkspace.scripted
```

One warning appears at start, unrelated to F-10: `custom action 'reject()' conflicts with method in base class` (WorkspaceService). No error.

## Settings and hub configuration after start

```
F10> SCRIPTED after start {"code":"SCRIPTED","value":"false"}
F10> hub config {"url":"http://localhost:4006","deploymentId":"mock-deployment","modelName":"mock-model","hasCredentials":false}
```

## Run 1: mock running

Server console:

```
[model] - model call: agent CLOSING_ADVISOR, step 1, call 1, prompt hash a10f3727...a274f47
[model] - model call: agent ACCRUALS, step 2, call 1, prompt hash 47f7353b...a44708
[model] - model call: agent CLOSING_ADVISOR, step 1, call 2, prompt hash 22a3bc08...05af6ac
[model] - model call: agent ACCRUALS, step 2, call 2, prompt hash f30ba618...bd5aa545
[model] - model call: agent ACCRUALS, step 2, call 3, prompt hash 07d0fae4...4d590
[model] - model call: agent ACCRUALS, step 2, call 4, prompt hash 120d4199...02c2
F10> run 1 settled ms 675
```

Storyline outcome (F-05 AC-6):

| Check | Expected | Actual |
|---|---|---|
| Step 1 "Read closing task list" | `DONE` | `DONE` |
| Step 2 "Post accruals" | `NEEDS_DECISION` | `NEEDS_DECISION` |
| Steps 3 to 5 | `NOT_STARTED` | `NOT_STARTED` x3 |
| Posted documents by `AGENT_ACCR_01` | `0100000001` to `0100000007`, receipts `4500001001` to `4500001007` | `0100000001`/`4500001001` 25,000.00; `…02`/`…1002` 4,800.00; `…03`/`…1003` 7,350.00; `…04`/`…1004` 9,900.00; `…05`/`…1005` 12,750.00; `…06`/`…1006` 3,260.00; `…07`/`…1007` 18,600.00 (sum of debit lines) |
| Proposal | one `PENDING`, 48,200.00 EUR, `OVER_LIMIT`, `isAnomaly` true | "Accrual for purchase order 4500001008", 48200.00 EUR, `OVER_LIMIT`, `isAnomaly` true, `referenceAverage` 16100.00, `PENDING` |
| `postingsAuto` | 7 | 7 |
| `blockersAtStart` / `blockersNow` | 5 / 6 | 5 / 6 |
| Run status | `WAITING_FOR_DECISION` | `WAITING_FOR_DECISION` |

`ModelUsageStats` of run 1 (AC-30):

| consumer | calls | inputTokens | outputTokens | Expected |
|---|---|---|---|---|
| `CLOSING_ADVISOR` | 2 | 1550 | 24 | 2 / 1,550 / 24 |
| `ACCRUALS` | 4 | 8860 | 467 | 4 / 8,860 / 467 |

## Run 2: mock stopped (AC-32 by hand)

```
[model] - model call failed without an HTTP answer: Request failed with status code undefined.
[orchestrator] - model call 1 of CLOSING_ADVISOR failed: model.serviceUnreachable
[model] - model call failed without an HTTP answer: Request failed with status code undefined.
[orchestrator] - model call 1 of ACCRUALS failed: model.serviceUnreachable
F10> run 2 settled ms 249
F10> run 2 run {"status":"FAILED","postingsAuto":0,"blockersAtStart":5,"blockersNow":5}
```

Steps 1 and 2 `FAILED`, steps 3 to 5 `NOT_STARTED`, no proposal, no `ModelUsageStats` row, run `FAILED`, within 0.25 s. The plain-language activity entry was not read in this run; it is covered by the AC-32 test.

## Mock model service log (terminal 1, complete)

```
> closeworkspace@0.1.0 mock-model
> tsx mock-model/main.ts

[mock-model] - serving 6 model replies at http://127.0.0.1:4006
[mock-model] - mock model service started at http://127.0.0.1:4006
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/1
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/1
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for CLOSING_ADVISOR/1/2
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/2
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/3
[mock-model] - POST /v2/inference/deployments/mock-deployment/v2/completion answered 200 for ACCRUALS/2/4
[mock-model] - GET / answered 404
... (the same line once per second, 43 lines in all: the REPL's reachability probe while waiting for the mock to be stopped)
```

The log holds method, path, status and request key only: no request or answer bodies. `grep -iE '\bsap\b|joule|@|password|secret'` over the log matches only npm's script banner `closeworkspace@0.1.0` (the package version, printed by npm, not by the mock). No e-mail address, no credential, no SAP or Joule identity.

## Result

AC-34 met: both processes started without an error, with no binding and no credentials; `SCRIPTED` was `false` after start; the run reached the storyline outcome through the live adapter and the mock model service; `ModelUsageStats` shows the token counts of AC-30.
