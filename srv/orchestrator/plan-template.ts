/** The plan template of a close run (INT-02; F-05 decision 1). */

/** Values of the Agents codes a plan step can name. */
export type AgentCode = 'CLOSING_ADVISOR' | 'ACCRUALS' | 'INTERCOMPANY' | 'CASH_MATCHING' | 'RECEIVABLES';

export interface PlanTemplateStep {
  seqNo: number;
  titleKey: string;
  agentCode: AgentCode | null;
  /** Steps 1 and 2 start together; steps 3 and 4 wait for their agents (INT-06), step 5 for INT-09. */
  startsAtRunStart: boolean;
}

export const PLAN_TEMPLATE: readonly PlanTemplateStep[] = [
  { seqNo: 1, titleKey: 'plan.readClosingTaskList', agentCode: 'CLOSING_ADVISOR', startsAtRunStart: true },
  { seqNo: 2, titleKey: 'plan.postAccruals', agentCode: 'ACCRUALS', startsAtRunStart: true },
  { seqNo: 3, titleKey: 'plan.reconcileIntercompany', agentCode: 'INTERCOMPANY', startsAtRunStart: false },
  { seqNo: 4, titleKey: 'plan.matchUnappliedCash', agentCode: 'CASH_MATCHING', startsAtRunStart: false },
  { seqNo: 5, titleKey: 'plan.summariseCloseStatus', agentCode: null, startsAtRunStart: false },
];
