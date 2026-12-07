namespace closeworkspace;

type RunStatus : String(30) enum {
  PLANNING;
  RUNNING;
  WAITING_FOR_DECISION;
  COMPLETED;
  FAILED;
}

type RunMode : String(20) enum {
  LIVE;
  SIMULATED;
}

type RunScenario : String(30) enum {
  CLOSE_STATUS;
}

type MessageRole : String(20) enum {
  USER;
  ASSISTANT;
  SIGNAL;
}

type MessageIntent : String(30) enum {
  START_CLOSE_RUN;
  ASK_BLOCKERS;
  EXPLAIN_PROPOSAL;
  SHOW_EVIDENCE;
  REQUEST_DECISION;
  SUMMARISE;
  SCHEDULE_CHECK;
  OUT_OF_SCOPE;
}

type PlanStepStatus : String(30) enum {
  NOT_STARTED;
  IN_PROGRESS;
  NEEDS_DECISION;
  HANDED_OVER;
  DONE;
  REJECTED_RETURNED;
  READY;
  FAILED;
}

type AgentActionStatus : String(20) enum {
  IN_PROGRESS;
  DONE;
  FAILED;
}

type ProposalStatus : String(20) enum {
  PENDING;
  APPROVED;
  REJECTED;
  POSTED;
  REVERSED;
}

type ProposalReasonCode : String(30) enum {
  OVER_LIMIT;
  SECOND_COMPANY_CODE;
  NO_UNIQUE_MATCH;
}

type HandoffStatus : String(20) enum {
  OPEN;
  RESOLVED;
  NEEDS_DECISION;
}

type ScheduledCheckStatus : String(20) enum {
  ACTIVE;
  CANCELLED;
  ENDED;
}

type SignalStatus : String(10) enum {
  NEW;
  SEEN;
}

type ActorType : String(20) enum {
  AGENT;
  HUMAN;
  SCHEDULE;
}

type SettingCode : String(30) enum {
  AUTO_POST_LIMIT;
  CUSTOMER_RULE;
  MODE;
  SCRIPTED;
  SCENE;
  PNL_ACCOUNT_RANGES;
  DEFAULT_COMPANY_CODE;
  DEFAULT_FISCAL_PERIOD;
}

type TraceAction : String(30) enum {
  START_RUN;
  COMPLETE_STEP;
  POSTED;
  CLEARED;
  APPROVAL_REQUESTED;
  APPROVED;
  REJECTED;
  REVERSED;
  REOPENED;
  PERMISSION_DENIED;
  TOOL_CALL;
}

type TraceOutcome : String(20) enum {
  SUCCEEDED;
  FAILED;
}

type AgentCode : String(30) enum {
  CLOSING_ADVISOR;
  ACCRUALS;
  INTERCOMPANY;
  CASH_MATCHING;
  RECEIVABLES;
}

type ModelUsageConsumer : String(30) enum {
  CLOSING_ADVISOR;
  ACCRUALS;
  INTERCOMPANY;
  CASH_MATCHING;
  RECEIVABLES;
  CONVERSATION;
}

type OpenItemAccountType : String(20) enum {
  CUSTOMER;
  SUPPLIER;
}
