import type { RunStatus } from './run-state';

/**
 * Whether a close request typed into the conversation may start a run (INT-01 Q1 a, Q3 a+d, Q9 b, D5 a, R9).
 * Missing values come from the defaults; only the default company code and period are closable (D5); the company
 * code must be one of the user's (R9); no second run while one for the same company code and period is not finished
 * (Q9). Pure: the caller passes the defaults, the user's company codes and the runs in.
 */

export interface StartScopeInput {
  extracted: { companyCode?: string; fiscalPeriod?: string };
  defaults: { companyCode: string; fiscalPeriod: string };
  userCompanyCodes: readonly string[];
  /** Runs to check against; COMPLETED and FAILED runs are ignored. */
  unfinishedRuns: readonly { id: string; title: string; companyCode: string; fiscalPeriod: string; status: RunStatus }[];
}

export type StartDecision =
  | {
      kind: 'START';
      companyCode: string;
      fiscalPeriod: string;
      assumed: { companyCode: boolean; fiscalPeriod: boolean };
    }
  | { kind: 'REFUSE'; reason: 'COMPANY_CODE'; companyCode: string; closableCompanyCode: string }
  | { kind: 'REFUSE'; reason: 'PERIOD'; fiscalPeriod: string; closableFiscalPeriod: string }
  | { kind: 'REFUSE'; reason: 'UNFINISHED_RUN'; runId: string; title: string };

const FINISHED: readonly RunStatus[] = ['COMPLETED', 'FAILED'];

/** START with the values and what was assumed, or REFUSE with the reason and the values a reply names. */
export function decideStart(input: StartScopeInput): StartDecision {
  const { extracted, defaults } = input;
  const companyCode = extracted.companyCode ?? defaults.companyCode;
  const fiscalPeriod = extracted.fiscalPeriod ?? defaults.fiscalPeriod;
  if (companyCode !== defaults.companyCode || !input.userCompanyCodes.includes(companyCode)) {
    return { kind: 'REFUSE', reason: 'COMPANY_CODE', companyCode, closableCompanyCode: defaults.companyCode };
  }
  if (fiscalPeriod !== defaults.fiscalPeriod) {
    return { kind: 'REFUSE', reason: 'PERIOD', fiscalPeriod, closableFiscalPeriod: defaults.fiscalPeriod };
  }
  const open = input.unfinishedRuns.find(
    (run) => !FINISHED.includes(run.status) && run.companyCode === companyCode && run.fiscalPeriod === fiscalPeriod,
  );
  if (open) {
    return { kind: 'REFUSE', reason: 'UNFINISHED_RUN', runId: open.id, title: open.title };
  }
  return {
    kind: 'START',
    companyCode,
    fiscalPeriod,
    assumed: { companyCode: extracted.companyCode === undefined, fiscalPeriod: extracted.fiscalPeriod === undefined },
  };
}
