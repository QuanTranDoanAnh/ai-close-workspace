# F-10 recording procedure

This is for the user (plan task 10). Claude never runs these commands, never reads the binding and never reads `.cdsrc-private.json`. Every command runs from the repository root on the F-10 branch.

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
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-10/spike/run-1.json
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-10/spike/run-2.json
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report docs/work/F-10/spike/run-3.json
```

The stored responses are not changed by these runs.

## Recording run

When the spike runs reach the outcome, record once with `--write`:

```
npx cds bind --exec --profile hybrid -- npm run record:storyline -- --write --report docs/work/F-10/spike/recording.json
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

- the three spike reports and the recording report under `docs/work/F-10/spike/`;
- the console output of every run and the elapsed time of the recording run;
- the changed `srv/adapters/model/storyline-responses.json` (left in the working tree, not committed);
- the model name and the region, if you want them named in the spike result.

## Check the replay afterwards

```
npx jest test/orchestrator/storyline-run test/adapters/model
```

The AC-17 tests in `test/adapters/model/replay-adapter.test.ts` and the "tokens greater than 0" test in `test/orchestrator/storyline-run.test.ts` turn green only after the recording run has written the stored responses. All other tests of the two files must stay green. Then run `npm test` and `npm run lint`.

Note: Jest needs Node's `--experimental-vm-modules` flag to load the ES-module AI SDK. Until `package.json` runs Jest with that flag, prefix the commands with it, for example `NODE_OPTIONS=--experimental-vm-modules npx jest ...` in Git Bash or `$env:NODE_OPTIONS='--experimental-vm-modules'; npx jest ...` in PowerShell.
