using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service WorkspaceService {
  @readonly entity Runs as projection on closeworkspace.Runs {
    *,
    case status
      when 'PLANNING'             then 5
      when 'RUNNING'              then 5
      when 'WAITING_FOR_DECISION' then 2
      when 'COMPLETED'            then 3
      when 'FAILED'               then 1
    end as statusCriticality : Integer
  };
  @readonly entity Messages as projection on closeworkspace.Messages;
  @readonly entity PlanSteps as projection on closeworkspace.PlanSteps {
    *,
    case status
      when 'NOT_STARTED'       then 0
      when 'IN_PROGRESS'       then 5
      when 'NEEDS_DECISION'    then 2
      when 'HANDED_OVER'       then 5
      when 'DONE'              then 3
      when 'REJECTED_RETURNED' then 1
      when 'READY'             then 5
      when 'FAILED'            then 1
    end as statusCriticality : Integer
  };
  @readonly entity AgentActions as projection on closeworkspace.AgentActions {
    *,
    case status
      when 'IN_PROGRESS' then 5
      when 'DONE'        then 3
      when 'FAILED'      then 1
    end as statusCriticality : Integer
  };
  @readonly entity Proposals as projection on closeworkspace.Proposals {
    *,
    case status
      when 'PENDING'  then 2
      when 'APPROVED' then 5
      when 'POSTED'   then 3
      when 'REJECTED' then 1
      when 'REVERSED' then 0
    end as statusCriticality : Integer
  };
  @readonly entity Handoffs as projection on closeworkspace.Handoffs {
    *,
    case status
      when 'OPEN'           then 5
      when 'RESOLVED'       then 3
      when 'NEEDS_DECISION' then 2
    end as statusCriticality : Integer
  };
  @readonly entity ScheduledChecks as projection on closeworkspace.ScheduledChecks; // statuses wait for INT-13 (decision 1)
  @readonly entity Signals         as projection on closeworkspace.Signals;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity MappingEntries  as projection on closeworkspace.MappingEntries;

  // decision 6, widened by INT-01 Q1: MODE and the two defaults the empty header shows, read only;
  // every other setting stays invisible to this service
  @readonly entity Settings as projection on closeworkspace.Settings
    where code in ('MODE', 'DEFAULT_COMPANY_CODE', 'DEFAULT_FISCAL_PERIOD');

  @(requires: 'Controller') action approve(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reject(proposalID : UUID)  returns Proposals;
  @(requires: 'Controller') action reverse(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reopen(proposalID : UUID)  returns Proposals;

  // INT-01: runID empty means the message may start a new run (architecture 9)
  @(requires: 'Controller') action sendMessage(
    runID : UUID,
    text  : String(2000)
  ) returns Messages;
}
