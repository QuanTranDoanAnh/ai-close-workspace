namespace closeworkspace;

using { cuid, managed } from '@sap/cds/common';
using {
  closeworkspace.ActorType,
  closeworkspace.AgentActionStatus,
  closeworkspace.AgentCode,
  closeworkspace.HandoffStatus,
  closeworkspace.MessageIntent,
  closeworkspace.MessageRole,
  closeworkspace.ModelUsageConsumer,
  closeworkspace.PlanStepStatus,
  closeworkspace.ProposalReasonCode,
  closeworkspace.ProposalStatus,
  closeworkspace.RunMode,
  closeworkspace.RunScenario,
  closeworkspace.RunStatus,
  closeworkspace.ScheduledCheckStatus,
  closeworkspace.SettingCode,
  closeworkspace.SignalStatus,
  closeworkspace.TraceAction,
  closeworkspace.TraceOutcome,
} from './types';

entity Runs : cuid, managed {
  title            : String(120);
  goalText         : String(500);
  scenario         : RunScenario;
  companyCode      : String(4);
  fiscalPeriod     : String(7);
  mode             : RunMode;
  status           : RunStatus;
  startedBy        : String(60);
  authSnapshot     : String(1000);
  changeCounter    : Integer default 0;
  postingsAuto     : Integer default 0;
  postingsApproved : Integer default 0;
  blockersAtStart  : Integer;
  blockersNow      : Integer;
  closeReadyAt     : Timestamp;
  messages         : Composition of many Messages on messages.run = $self;
  steps            : Composition of many PlanSteps on steps.run = $self;
  proposals        : Composition of many Proposals on proposals.run = $self;
  actions          : Composition of many AgentActions on actions.run = $self;
  checks           : Composition of many ScheduledChecks on checks.run = $self;
  signals          : Composition of many Signals on signals.run = $self;
  events           : Composition of many TraceEvents on events.run = $self;
}

entity Messages : cuid, managed {
  run             : Association to Runs;
  seqNo           : Integer;
  role            : MessageRole;
  text            : String(2000);
  intent          : MessageIntent;
  proposal        : Association to Proposals;
  isQuickDecision : Boolean default false;
}

entity PlanSteps : cuid, managed {
  run    : Association to Runs;
  seqNo  : Integer;
  title  : String(80);
  note   : String(200);
  agent  : Association to Agents;
  status : PlanStepStatus;
}

entity AgentActions : cuid, managed {
  run        : Association to Runs;
  step       : Association to PlanSteps;
  agent      : Association to Agents;
  text       : String(300);
  status     : AgentActionStatus;
  occurredAt : Timestamp;
}

entity Proposals : cuid, managed {
  run              : Association to Runs;
  step             : Association to PlanSteps;
  title            : String(120);
  summary          : String(500);
  amount           : Decimal(15, 2);
  currency         : String(3);
  agent            : Association to Agents;
  reasonCode       : ProposalReasonCode;
  reasonText       : String(200);
  effectOnResult   : Decimal(15, 2);
  blockersDelta    : Integer;
  isAnomaly        : Boolean default false;
  referenceAverage : Decimal(15, 2);
  status           : ProposalStatus;
  documentNumber   : String(20);
  idempotencyKey   : String(80);
  decidedBy        : String(60);
  decidedAt        : Timestamp;
  postingDate      : Date;
  reference        : String(40);
  lines            : Composition of many ProposalLines on lines.proposal = $self;
  sources          : Composition of many EvidenceItems on sources.proposal = $self;
}

entity ProposalLines : cuid, managed {
  proposal           : Association to Proposals;
  companyCode        : String(4);
  glAccount          : String(10);
  accountText        : String(60);
  debit              : Decimal(15, 2);
  credit             : Decimal(15, 2);
  currency           : String(3);
  partnerCompanyCode : String(4);
}

entity EvidenceItems : cuid, managed {
  proposal    : Association to Proposals;
  description : String(200);
  reference   : String(40);
}

entity Handoffs : cuid, managed {
  run       : Association to Runs;
  fromAgent : Association to Agents;
  toAgent   : Association to Agents;
  subject   : String(200);
  reference : String(40);
  status    : HandoffStatus;
}

entity ScheduledChecks : cuid, managed {
  run             : Association to Runs;
  step            : Association to PlanSteps;
  intervalMinutes : Integer;
  status          : ScheduledCheckStatus;
  lastCheckedAt   : Timestamp;
  nextDueAt       : Timestamp;
  lastResult      : String(200);
}

entity Signals : cuid, managed {
  run         : Association to Runs;
  sourceCheck : Association to ScheduledChecks;
  text        : String(300);
  reference   : String(40);
  status      : SignalStatus;
  occurredAt  : Timestamp;
}

entity TraceEvents : cuid, managed {
  run             : Association to Runs;
  occurredAt      : Timestamp;
  actor           : String(60);
  actorType       : ActorType;
  actionName      : TraceAction;
  text            : String(300);
  reference       : String(40);
  sourceReference : String(40);
  outcome         : TraceOutcome;
}

entity Agents {
  key code           : AgentCode;
      purpose        : String(200);
      owner          : String(60);
      tools          : String(500);
      autonomyRule   : String(200);
      technicalUser  : String(40);
      allowedActions : String(200);
      companyCodes   : String(100);
}

entity ModelUsageStats : cuid, managed {
  run          : Association to Runs;
  consumer     : ModelUsageConsumer;
  calls        : Integer default 0;
  inputTokens  : Integer default 0;
  outputTokens : Integer default 0;
}

entity MappingEntries : cuid, managed {
  seqNo       : Integer;
  part        : String(80);
  counterpart : String(120);
  statusText  : String(200);
}

entity Settings {
  key code  : SettingCode;
      value : String(1000);
}
