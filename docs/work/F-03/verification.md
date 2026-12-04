---
id: F-03
verdict: pending (developer evidence of tasks 10 and 11; independent verification by spec-verifier still to run)
verified-against: feature/20261204_04_ports-and-adapters, uncommitted working tree, compared with main
date: 2026-12-04
---

# Verification of F-03

Evidence recorded by backend-developer for plan tasks 10 and 11. Runtime: Node.js `v24.19.0`, `@sap/cds` 10.2.2.

## Task 10: local run (AC-28)

`npx cds watch` and `npm run bank` started side by side in the background; then `curl -i "http://localhost:4005/statement-lines?companyCode=1010"`; then both processes stopped (`taskkill /T /F` on the listening PIDs; ports 4004 and 4005 free afterwards).

`npx cds watch` (relevant lines): `loaded model from 8 file(s)`, `connect to db > sqlite { url: ':memory:' }`, 12 lines `> init from db\data\<file>.csv` including `sim-BankLines.csv`, `successfully deployed to in-memory database.`, `serving DemoAdminService`, `serving GovernanceService`, `serving WorkspaceService`, `server listening on { url: 'http://localhost:4004' }`, `server v10.2.2 launched in 4423 ms`. No error or warning line.

`npm run bank` (complete output):

```
> closeworkspace@0.1.0 bank
> tsx mock-bank/main.ts

[mock-bank] - serving 1 statement lines at http://127.0.0.1:4005/statement-lines
[mock-bank] - mock bank started at http://127.0.0.1:4005
[mock-bank] - GET /statement-lines answered 200
```

Response:

```
HTTP/1.1 200 OK
Content-Type: application/json

[{"ID":"000000f0-0000-4000-8000-000000000001","companyCode":"1010","houseBank":"DEMO1","valueDate":"2026-10-02","businessPartner":"DC03","payerName":"Demo Customer 03","reference":"TRF-77310","amount":"6480.00","currency":"EUR","createdAt":"2026-12-04T04:50:19.818Z"}]
```

Identity check: `grep -i -E "\bsap\b|joule|@|password|secret"` over the mock bank output and the response matches one line only, `> closeworkspace@0.1.0 bank`, which is the npm script banner (package name and version), not a line written by the mock bank. The three `[mock-bank]` log lines and the response body contain no match. `grep -n -i -E "\bsap\b|joule|@[a-z0-9-]+\.[a-z]|password|secret" db/data/sim-BankLines.csv`: no output, exit 1. Automated part: `mock bank (mock-bank/server) serves no SAP or Joule identity, e-mail address or credential (F-03 AC-28, R8)` and `... logs no SAP or Joule identity, e-mail address or credential (F-03 AC-28, R8)` pass; the mock bank logs one line at start, one per request and one at stop through `cds.log('mock-bank')` (`mock-bank/server.ts`), so the log check is not vacuous.

## Task 11: gates

| Command | Result |
|---|---|
| `npm run lint` | exit 0. `pass es`, `pass format`, `pass types`, `pass cds`, `pass files`, `pass fiori`, `pass i18n`, `pass btp`, `pass ui5`. No suppression comment added. |
| `npm test` | `Test Suites: 14 passed, 14 total`, `Tests: 196 passed, 196 total`, exit 0 (F-01 service tests, F-02 `test/db` tests and the 83 F-03 tests). |
| `npx jest test/ports test/adapters test/mock-bank` | `Test Suites: 7 passed, 7 total`, `Tests: 83 passed, 83 total`. |
| `git diff main --stat -- tools/lint` | no output. |
| `git grep -n -E "@sap-ai-sdk\|langchain\|langgraph" -- srv mock-bank` | no output, exit 1. The new files are not yet tracked, so the same pattern was also run with `grep -rn ... srv mock-bank`: no output, exit 1. |
| `git grep -n -E "process\.env\|console\." -- srv` | no output, exit 1; `grep -rn` over the working tree: no output, exit 1. |
| `git grep -n -E "https?://" -- test` | no output (new test files untracked). `grep -rn -E "https?://" test`: one line, `test/helpers/http-stand-in.ts:22: url: \`http://127.0.0.1:${port}\``. The mock bank and stand-ins are started on `127.0.0.1` port 0 inside the tests and closed in `afterAll`. |
| `git log main..HEAD --format=%s` | no output: nothing of F-03 is committed yet (the orchestrator commits). To re-run after the commits for AC-29. |
| `git branch --show-current` | `feature/20261204_04_ports-and-adapters` (GIT-02 pattern). |

## Files of tasks 6 to 9

- `srv/adapters/index.ts` (binding `bindPorts`, `Ports`, `PortMode`)
- `srv/adapters/sim/closing-task.adapter.ts` (`SimClosingTaskAdapter`)
- `srv/adapters/sim/ledger.adapter.ts` (`SimLedgerAdapter`: reads, `postJournalEntry`, `clearOpenItem`)
- `srv/adapters/bank/bank.adapter.ts` (`BankAdapter` over `cds.connect.to('bankMock', …)`, 5-second `requestTimeout`)
- `mock-bank/statement-lines.ts`, `mock-bank/server.ts`, `mock-bank/main.ts`
- `package.json`: script `bank`, section `cds.requires.bankMock` (local `credentials.url`, `[production]` destination `BANK_MOCK`)
