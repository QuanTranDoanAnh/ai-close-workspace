---
id: F-01
verdict: PASS
verified-against: feature/20261125_06_project-skeleton at 32dcc97
date: 2026-11-25
---

# Verification of F-01

Independent verification by spec-verifier. Every command below was re-run on 2026-11-25; the developer's earlier evidence was not relied on. AC-1 to AC-12 are met. AC-13 (STATUS.md row `Done`) is set by the orchestrator after this verdict and is recorded as pending, not as a finding.

Runtime: Node.js `v24.19.0` (plan decision 5: evidence on Node.js 24 only).

## Acceptance criteria

| ID | Verdict | Evidence (test name, command and output, or file and line) |
|---|---|---|
| AC-1 | pass | `npm ci`: exit code 0 (installs from the committed `package-lock.json`, BTP-09). `git config core.hooksPath` afterwards prints `.githooks`. |
| AC-2 | pass | `npm run lint:selftest`: last lines `pass  bad messages are rejected` / `self-test passed`, exit code 0. |
| AC-3 | pass | `npm run lint`, exit code 0. Summary: `pass es`, `pass format`, `pass types`, `pass cds`, `pass files`, `pass fiori`, `pass i18n`, `pass btp`, `pass ui5`; every checker reports `0 error(s), 0 warning(s)`. `git diff main --stat -- tools/lint` prints nothing. Added lines of `git diff main..HEAD` (lock file excluded) searched for `eslint-disable`, `ts-ignore`, `ts-expect-error`, `ts-nocheck`, `prettier-ignore`, `ui5lint-disable`: no match. |
| AC-4 | pass | `npm test`: `Test Suites: 3 passed, 3 total`, `Tests: 5 passed, 5 total`, exit code 0 (run twice, before and after `npm ci`). |
| AC-5 | pass | Passing tests: `WorkspaceService serves the index page (F-01 AC-5)` (`GET /`, `test/workspace-service.test.ts:8-11`), `WorkspaceService serves the service root (F-01 AC-5)` (`test/workspace-service.test.ts:13-16`), `WorkspaceService runs on in-memory SQLite (F-01 AC-5)` (`test/workspace-service.test.ts:18-22`, asserts `kind` `sqlite` and `url` `:memory:`), `GovernanceService serves the service root (F-01 AC-5)` (`test/governance-service.test.ts:8-11`), `DemoAdminService serves the service root (F-01 AC-5)` (`test/demo-admin-service.test.ts:8-11`). Each file starts the server in process with `cds.test(...)` at line 4; requests go to that in-process server only (no adapter or remote service exists). |
| AC-6 | pass | `npx cds watch` log: `loaded model from 3 file(s)`, `connect to db > sqlite { url: ':memory:' }`, `successfully deployed to in-memory database.`, `serving DemoAdminService`, `serving GovernanceService`, `serving WorkspaceService` with `.ts` impl, `server listening on { url: 'http://localhost:4004' }`, `server v10.2.2 launched in 1930 ms`. `grep -i "error\|warn"` on the log: no line. `GET /` returns `index 200`; the page names `Demo Admin Service`, `Governance Service`, `Workspace Service`, and its only kind pills are `kind-pill kind-schema` (3 times), so no entity is listed. Service roots with user `alice`: `200` with `"value":[]` each. Server stopped afterwards (port 4004 free). |
| AC-7 | pass | `npx tsc --noEmit -p .`: no output, exit 0. `npm run lint:types` passes inside `npm run lint` (`tsc --noEmit -p tsconfig.json`). TypeScript sources: `srv/*-service.ts` (3), `test/*-service.test.ts` (3). `find srv test app -name "*.js"`: no file. |
| AC-8 | pass | `ls app`: `admin`, `governance`, `workspace`. `npm run lint:files`: `check-files: 0 error(s), 0 warning(s)`. Apps registered in `tools/lint/standards.config.mjs:121` onwards (unchanged on the branch). |
| AC-9 | pass | `npm run lint:ui5`: `run-ui5lint: no app with a webapp folder found, nothing to check` (step `pass ui5`). `app/workspace/ui5lint.config.mjs` is byte-identical to `tools/lint/templates/ui5lint.config.mjs` (`diff` empty). No `webapp/`, no `manifest.json`, no `app/workspace/tsconfig.json` (plan decision 1, open question 3). `app/*/ui5.yaml:1-4`: `specVersion: '4.0'`, `name: vn.fsoft.sap.ai.closeworkspace.<app>`, `type: application`. |
| AC-10 | pass | `npm run lint:btp`: `check-btp: 0 error(s), 0 warning(s)`. `package.json`: `"private": true`, `"node": ">=22.12"`, `"test": "jest"` with `ts-jest` transform, `"watch": "cds-tsx watch"`; all added ranges are caret ranges with an exact floor. `.gitignore:10-12`: `default-env.json`, `.env`, `.cdsrc-private.json`. `npm run watch` log: `> cds-tsx watch`, `sqlite { url: ':memory:' }`, three `impl: 'srv\\<name>-service.ts'`, `launched in 1813 ms`; `GET /` 200, three service roots 200. |
| AC-11 | pass | Over `git diff main..HEAD --name-only`: `git grep -n -i -E "joule\|sap (ai\|business\|build) .*product"` exit 1 (no match). `git grep -n -i -E "password\|clientsecret\|BEGIN PRIVATE KEY"` (lock file excluded): only `test/{demo-admin,governance,workspace}-service.test.ts:5`, the mocked demo user `alice` with `password: ''`, not a credential. `clientsecret` or `BEGIN PRIVATE KEY` in `package-lock.json`: no match. |
| AC-12 | pass | Branch `feature/20261125_06_project-skeleton` (GIT-02). 15 commits in `git log main..HEAD`; each full message piped to `node tools/lint/check-commit-msg.mjs -` exits 0 (negative check `bad subject` exits 1); longest subject 57 characters. Eleven `build(deps): add <pkg> <version>` commits each touch only `package.json` and `package-lock.json`: express, @cap-js/hana, @sap/xssec, @cap-js/sqlite, @cap-js/cds-typer, @sap/cds-dk, @cap-js/cds-test, jest, ts-jest, tsx, @sap/cds (moved to `dependencies`); `build(deps): configure jest and the tsx watch script` touches `package.json` only. `git diff main..HEAD -- package.json` adds exactly these packages, matching the plan's contract table. |
| AC-13 | met | `docs/work/STATUS.md:13`: the F-01 row shows `Done`, table format unchanged (set by the orchestrator after the PASS verdict, task 6). |

## Behavioural rules

| Rule | Test whose name contains the ID | Boundary covered | Verdict |
|---|---|---|---|
| R1 to R13 | none | none apply to F-01 (spec, "Rules that apply") | n/a |

## Checks run

| Command | Result line |
|---|---|
| `node -v` | `v24.19.0` |
| `npm ci` | exit 0 |
| `git config core.hooksPath` | `.githooks` |
| `npm run lint:selftest` | `self-test passed`, exit 0 |
| `npm run lint` | nine steps `pass`, exit 0 |
| `npm test` | `Test Suites: 3 passed, 3 total`, `Tests: 5 passed, 5 total` |
| `npx tsc --noEmit -p .` | no output, exit 0 |
| `npx cds watch`, `GET /` | `server listening on { url: 'http://localhost:4004' }`, `index 200` |
| `npm run watch`, `GET /` | `> cds-tsx watch`, `launched in 1813 ms`, `index 200` |
| `git diff main --stat -- tools/lint` | empty |
| `git grep` product names (changed files) | no match |
| `git grep` credentials (changed files) | only mocked user `alice` with `password: ''` |
| `check-commit-msg.mjs` over `main..HEAD` | 15 of 15 accepted |

## Scope and architecture

- Files changed outside the plan: none. `git diff main..HEAD --stat` lists 15 files, all named in tasks 1 to 4. Uncommitted `docs/work/F-01/plan.md`, `docs/work/STATUS.md` and `docs/work/F-01/fiori-review.md` are orchestrator and reviewer documents, not part of the change set.
- Behaviour no criterion asks for: none. Handlers `srv/*-service.ts:3-7` only call `super.init()`.
- Tests changed to fit the implementation: none. The test files were added in `551e159` before the services (`32dcc97`) and not touched afterwards.
- Decisions or calculations outside `srv/policy/` and `srv/impact/`: none. No model use, no `ModelPort`, no amounts, accounts, document numbers or dates (R4, R13 not engaged).
- Non-negotiables: no SAP or Joule identity, no data, no credentials; services carry `@requires: 'authenticated-user'` (plan decision 3).

## Blocking findings

| # | Finding | File and line | Owner agent |
|---|---|---|---|

None.

## Notes (not blocking)

- `npm ci` reports moderate and high vulnerabilities in the transitive dependency tree; no criterion covers this. Review with `npm audit` separately if wanted.
- Commit `13b704c build(workspace): add ui5 config to the three app folders` uses scope `workspace` for changes in all three app folders; the commit-msg hook accepts it.
- `ts-jest` warning TS151002 (`module: NodeNext` without `isolatedModules`) is expected noise per the plan.
- On Windows the `cds watch` child process survives the shell; it was ended by PID after each run.
