# F-10 recording procedure

This is for the user (plan task 10). The T3 spike runs and the recording run are performed in F-11, once an SAP AI Core instance exists (spec Q3); their reports go to `docs/work/F-11/spike/`. Until then, the local run against the mock model service below needs no binding and no credentials. Claude never runs the hybrid-profile commands, never reads the binding and never reads `.cdsrc-private.json`. Every command runs from the repository root on the F-11 branch.

## What the command does

`npm run record:storyline` runs `srv/orchestrator/record-storyline.ts`. Each time it:

1. loads the CDS model and the seed into a new in-memory SQLite database, so every run starts on a freshly loaded seed;
2. uses the fixed clock 2026-10-31T10:00:00Z;
3. builds the live adapter from `cds.env.requires.generativeAiHub` (binding present, `deploymentId`, `modelName`, `resourceGroup`);
4. starts the storyline run (company code 1010, period 10/2026, user `controller`) with `SCRIPTED` = `false`, so steps 1 and 2 (closing advisor and accruals) call the model through the generative AI hub; the replay adapter is not used;
5. checks the storyline outcome of F-05 AC-6 (steps, documents `0100000001` to `0100000007`, one pending 48,200.00 EUR `OVER_LIMIT` proposal flagged as an anomaly, `postingsAuto` 7, `blockersNow` 6, run `WAITING_FOR_DECISION`);
6. writes the run report to the file given with `--report`;
7. with `--write`, and only when the outcome holds and every model call succeeded, replaces the `CLOSING_ADVISOR` and `ACCRUALS` entries in `srv/adapters/model/storyline-responses.json`. Entries of other agents are kept. Without `--write`, or when the outcome is not reached, the file stays as it is;
8. exits with code 1 when the outcome was not reached or the hub is not configured, and with 0 otherwise.

## One-time setup

1. Log in to Cloud Foundry in the subaccount that holds the SAP AI Core instance (`cf login`).
2. Bind the local hybrid profile to the instance and a service key. This stores only a reference in your `.cdsrc-private.json`, not the credentials:

   ```
   npx cds bind generativeAiHub --to <ai-core-instance>:<service-key> --for hybrid
   ```

3. In the same `.cdsrc-private.json`, add the deployment and the model to the `[hybrid]` profile of `requires.generativeAiHub`. The file is git-ignored; do not commit it:

   ```json
   {
     "requires": {
       "[hybrid]": {
         "generativeAiHub": {
           "deploymentId": "<orchestration deployment ID>",
           "modelName": "<tool-calling model name, for example as listed in the orchestration scenario>"
         }
       }
     }
   }
   ```

   `resourceGroup` defaults to `default` (from `package.json`). Set it here too if the orchestration deployment lives in another resource group.

4. Check that the configuration resolves (prints no credentials if you leave out `credentials`):

   ```
   npx cds env requires.generativeAiHub.deploymentId --profile hybrid
   npx cds env requires.generativeAiHub.modelName --profile hybrid
   ```

## T3 spike: three runs without writing

Run the command three times. Each run starts on a freshly loaded seed:

```
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-11/spike/run-1.json
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-11/spike/run-2.json
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-11/spike/run-3.json
```

The stored responses are not changed by these runs.

## Recording run

When the spike runs reach the outcome, record once with `--write`:

```
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --write --report docs/work/F-11/spike/recording.json
```

Measure the elapsed time of this command (for example with `Measure-Command { ... }` in PowerShell or `time` in Git Bash) and keep the console output. AC-25 asks for the command, its output and the elapsed time.

If the model does not batch its tool calls and the accruals step fails at the limit of 8 iterations, the outcome is not reached and nothing is written (Q6). Do not retry with other settings; report it, because T3 is then a blocker.

## What the report holds

Each report is a JSON file with:

- `outcomeHolds`, `deviations` (each with the check, the expected and the actual value), `written`;
- `elapsedMs` (start to the end of steps 1 and 2) and `firstDecisionMs` (to the first decision point, when reached);
- `model` (the configured model name);
- `calls`: one entry per model call with its key (`consumer`, `stepSeqNo`, `callNo`), `kind`, `promptHash`, `latencyMs`, `inputTokens`, `outputTokens`, `toolCallCount`, the raw `toolCalls` as the model returned them, the resulting `selection` or `phrasing`, or the `failure` text key.

The reports contain tool references (material documents) and the model's selections only; no credentials and no prompts.

## What to send back

- the three spike reports and the recording report under `docs/work/F-11/spike/`;
- the console output of every run and the elapsed time of the recording run;
- the changed `srv/adapters/model/storyline-responses.json` (left in the working tree, not committed);
- the model name and the region, if you want them named in the spike result.

## Check the replay afterwards

```
npx jest test/orchestrator/storyline-run test/adapters/model
```

The four AC-17 tests and the "tokens greater than 0" test were handed over to F-11 (see the F-10 plan, section "Handed over to F-11"); F-11 adds them back and they turn green only after its recording run. Then run `npm test` and `npm run lint`.

Note: Jest compiles the ES-module AI SDK through ts-jest (`tsconfig.jest.json`, `transformIgnorePatterns` in `package.json`), so no Node flag is needed.

## Local run against the mock model service

A dry run of the live adapter without any binding or credentials (AC-34). It uses the `mock-model` profile, never `hybrid`, and changes no file. Evidence of the run on 2026-12-06: `docs/work/F-10/local-run.md`.

Terminal 1, the mock model service on 127.0.0.1:4006:

```
npm run mock-model
```

Terminal 2, the server in the `mock-model` profile with a REPL (route of F-06). At start it logs `setting SCRIPTED set to false from profile value closeworkspace.scripted`:

```
npx cds-tsx repl --run . --profile mock-model
```

In the REPL:

```js
const RS = require('./srv/orchestrator/run-start')
await SELECT.one.from('closeworkspace.Settings').where({ code: 'SCRIPTED' })   // value 'false'
const r = await RS.startRun({ companyCode: '1010', fiscalPeriod: '10/2026', goalText: 'Close October for company code 1010 and show me what is blocking', user: { id: 'controller', companyCodes: ['1010', '1710'] } })
await r.settled
await SELECT.one.from('closeworkspace.Runs').columns('status', 'postingsAuto', 'blockersNow').where({ ID: r.runId })
await SELECT.from('closeworkspace.PlanSteps').columns('seqNo', 'status').where({ run_ID: r.runId }).orderBy('seqNo')
await SELECT.from('closeworkspace.Proposals').columns('amount', 'reasonCode', 'isAnomaly', 'status').where({ run_ID: r.runId })
await SELECT.from('closeworkspace.ModelUsageStats').columns('consumer', 'calls', 'inputTokens', 'outputTokens').where({ run_ID: r.runId })
```

Expected: run `WAITING_FOR_DECISION`, `postingsAuto` 7, `blockersNow` 6; step 1 `DONE`, step 2 `NEEDS_DECISION`, steps 3 to 5 `NOT_STARTED`; one `PENDING` 48,200.00 EUR `OVER_LIMIT` proposal with `isAnomaly` true; usage `CLOSING_ADVISOR` 2 / 1550 / 24 and `ACCRUALS` 4 / 8860 / 467. The mock logs one line per request (`POST … answered 200 for <agent>/<step>/<call>`), without bodies.

Stop the mock (Ctrl+C in terminal 1) and start the same run again: steps 1 and 2 end `FAILED` with `model.serviceUnreachable`, nothing is posted, no usage is counted, run `FAILED`. End the REPL with `.exit`.
