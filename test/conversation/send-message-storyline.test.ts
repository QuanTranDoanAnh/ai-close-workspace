import cds from '@sap/cds';
import { STORYLINE_GOAL } from '../fixtures/classification-phrasings';
import { ACCRUALS_USER, STORYLINE_DOCUMENTS, documentsOfRun, journalOfRun, pendingProposals, runRow } from '../helpers/agent-run';
import { CONTROLLER_USER, SERVICE, onlyNewRun, runIds, sendMessage, waitForAgentWork } from '../helpers/conversation';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';
import { cents } from '../helpers/seed';

const test = cds.test(ROOT);
const { GET, POST } = test;

/**
 * INT-01 AC-7: a run started by the storyline goal, scripted and left alone, reaches the storyline outcome of F-05
 * AC-6 (R1): seven accruals posted by AGENT_ACCR_01, receipt 4500001001 at 25,000.00 EUR posted at the limit without
 * approval, one PENDING 48,200.00 EUR proposal OVER_LIMIT flagged as anomaly, run WAITING_FOR_DECISION.
 */
describe('a run started by the storyline goal, left alone until its agent work has ended (INT-01 AC-7, R1)', () => {
  let runId: string;

  beforeAll(async () => {
    await test.data.reset();
    const before = await runIds();
    await sendMessage(POST, STORYLINE_GOAL);
    runId = String((await onlyNewRun(before)).ID);
    await waitForAgentWork(runId);
  });

  it('posts documents 0100000001 to 0100000007 (INT-01 AC-7, R1)', async () => {
    expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
  });

  it('posts every document of the run by AGENT_ACCR_01 (INT-01 AC-7, R9)', async () => {
    expect([...new Set((await journalOfRun(runId)).map((line) => line.postedBy))]).toEqual([ACCRUALS_USER]);
  });

  it('posts receipt 4500001001 at 25,000.00 EUR without approval, at the limit (INT-01 AC-7, R1)', async () => {
    const lines = (await journalOfRun(runId)).filter((line) => line.reference === '4500001001');
    expect(lines.map((line) => cents(line.debit) + cents(line.credit)).sort()).toEqual([2_500_000, 2_500_000]);
  });

  it('holds one PENDING proposal of 48,200.00 EUR with reason OVER_LIMIT, flagged as anomaly (INT-01 AC-7, R1, R13)', async () => {
    const pending: Row[] = await pendingProposals(runId);
    expect(pending.map((row) => [cents(row.amount), row.reasonCode, Boolean(row.isAnomaly)])).toEqual([[4_820_000, 'OVER_LIMIT', true]]);
  });

  it('leaves the run WAITING_FOR_DECISION (INT-01 AC-7)', async () => {
    expect((await runRow(runId)).status).toBe('WAITING_FOR_DECISION');
  });

  it('serves the header status WAITING_FOR_DECISION with criticality 2, Critical, for "Needs your decision" (INT-01 AC-7, F-06 AC-22)', async () => {
    const response = await GET(`${SERVICE}/Runs(${runId})?$select=status,statusCriticality`, CONTROLLER_USER);
    expect(response.data).toMatchObject({ status: 'WAITING_FOR_DECISION', statusCriticality: 2 });
  });
});
