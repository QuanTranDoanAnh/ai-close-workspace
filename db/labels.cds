using { closeworkspace } from './schema';

annotate closeworkspace.Runs with {
  title            @title: '{i18n>common.title}';
  goalText         @title: '{i18n>run.goalText}';
  scenario         @title: '{i18n>run.scenario}';
  companyCode      @title: '{i18n>common.companyCode}';
  fiscalPeriod     @title: '{i18n>common.fiscalPeriod}';
  mode             @title: '{i18n>run.mode}';
  status           @title: '{i18n>common.status}';
  startedBy        @title: '{i18n>run.startedBy}';
  authSnapshot     @title: '{i18n>run.authSnapshot}';
  changeCounter    @title: '{i18n>run.changeCounter}';
  postingsAuto     @title: '{i18n>run.postingsAuto}';
  postingsApproved @title: '{i18n>run.postingsApproved}';
  blockersAtStart  @title: '{i18n>run.blockersAtStart}';
  blockersNow      @title: '{i18n>run.blockersNow}';
  closeReadyAt     @title: '{i18n>run.closeReadyAt}';
  messages         @title: '{i18n>run.messages}';
  steps            @title: '{i18n>run.steps}';
  proposals        @title: '{i18n>run.proposals}';
  actions          @title: '{i18n>run.actions}';
  checks           @title: '{i18n>run.checks}';
  signals          @title: '{i18n>run.signals}';
  events           @title: '{i18n>run.events}';
};

annotate closeworkspace.Messages with {
  run             @title: '{i18n>common.run}';
  seqNo           @title: '{i18n>common.seqNo}';
  role            @title: '{i18n>message.role}';
  text            @title: '{i18n>common.text}';
  intent          @title: '{i18n>message.intent}';
  proposal        @title: '{i18n>common.proposal}';
  isQuickDecision @title: '{i18n>message.isQuickDecision}';
};

annotate closeworkspace.PlanSteps with {
  run    @title: '{i18n>common.run}';
  seqNo  @title: '{i18n>common.seqNo}';
  title  @title: '{i18n>common.title}';
  note   @title: '{i18n>planStep.note}';
  agent  @title: '{i18n>common.agent}';
  status @title: '{i18n>common.status}';
};

annotate closeworkspace.AgentActions with {
  run        @title: '{i18n>common.run}';
  step       @title: '{i18n>common.step}';
  agent      @title: '{i18n>common.agent}';
  text       @title: '{i18n>common.text}';
  status     @title: '{i18n>common.status}';
  occurredAt @title: '{i18n>common.occurredAt}';
};

annotate closeworkspace.Proposals with {
  run              @title: '{i18n>common.run}';
  step             @title: '{i18n>common.step}';
  title            @title: '{i18n>common.title}';
  summary          @title: '{i18n>proposal.summary}';
  amount           @title: '{i18n>common.amount}';
  currency         @title: '{i18n>common.currency}';
  agent            @title: '{i18n>common.agent}';
  reasonCode       @title: '{i18n>proposal.reasonCode}';
  reasonText       @title: '{i18n>proposal.reasonText}';
  effectOnResult   @title: '{i18n>proposal.effectOnResult}';
  blockersDelta    @title: '{i18n>proposal.blockersDelta}';
  isAnomaly        @title: '{i18n>proposal.isAnomaly}';
  referenceAverage @title: '{i18n>proposal.referenceAverage}';
  status           @title: '{i18n>common.status}';
  documentNumber   @title: '{i18n>common.documentNumber}';
  idempotencyKey   @title: '{i18n>proposal.idempotencyKey}';
  decidedBy        @title: '{i18n>proposal.decidedBy}';
  decidedAt        @title: '{i18n>proposal.decidedAt}';
  postingDate      @title: '{i18n>proposal.postingDate}';
  reference        @title: '{i18n>common.reference}';
  lines            @title: '{i18n>proposal.lines}';
  sources          @title: '{i18n>proposal.sources}';
};

annotate closeworkspace.ProposalLines with {
  proposal           @title: '{i18n>common.proposal}';
  companyCode        @title: '{i18n>common.companyCode}';
  glAccount          @title: '{i18n>common.glAccount}';
  accountText        @title: '{i18n>proposalLine.accountText}';
  debit              @title: '{i18n>proposalLine.debit}';
  credit             @title: '{i18n>proposalLine.credit}';
  currency           @title: '{i18n>common.currency}';
  partnerCompanyCode @title: '{i18n>proposalLine.partnerCompanyCode}';
};

annotate closeworkspace.EvidenceItems with {
  proposal    @title: '{i18n>common.proposal}';
  description @title: '{i18n>evidenceItem.description}';
  reference   @title: '{i18n>common.reference}';
};

annotate closeworkspace.Handoffs with {
  run       @title: '{i18n>common.run}';
  fromAgent @title: '{i18n>handoff.fromAgent}';
  toAgent   @title: '{i18n>handoff.toAgent}';
  subject   @title: '{i18n>handoff.subject}';
  reference @title: '{i18n>common.reference}';
  status    @title: '{i18n>common.status}';
};

annotate closeworkspace.ScheduledChecks with {
  run             @title: '{i18n>common.run}';
  step            @title: '{i18n>common.step}';
  intervalMinutes @title: '{i18n>scheduledCheck.intervalMinutes}';
  status          @title: '{i18n>common.status}';
  lastCheckedAt   @title: '{i18n>scheduledCheck.lastCheckedAt}';
  nextDueAt       @title: '{i18n>scheduledCheck.nextDueAt}';
  lastResult      @title: '{i18n>scheduledCheck.lastResult}';
};

annotate closeworkspace.Signals with {
  run         @title: '{i18n>common.run}';
  sourceCheck @title: '{i18n>signal.sourceCheck}';
  text        @title: '{i18n>common.text}';
  reference   @title: '{i18n>common.reference}';
  status      @title: '{i18n>common.status}';
  occurredAt  @title: '{i18n>common.occurredAt}';
};

annotate closeworkspace.TraceEvents with {
  run             @title: '{i18n>common.run}';
  occurredAt      @title: '{i18n>common.occurredAt}';
  actor           @title: '{i18n>traceEvent.actor}';
  actorType       @title: '{i18n>traceEvent.actorType}';
  actionName      @title: '{i18n>traceEvent.actionName}';
  text            @title: '{i18n>common.text}';
  reference       @title: '{i18n>common.reference}';
  sourceReference @title: '{i18n>traceEvent.sourceReference}';
  outcome         @title: '{i18n>traceEvent.outcome}';
};

annotate closeworkspace.Agents with {
  code           @title: '{i18n>agent.code}';
  purpose        @title: '{i18n>agent.purpose}';
  owner          @title: '{i18n>agent.owner}';
  tools          @title: '{i18n>agent.tools}';
  autonomyRule   @title: '{i18n>agent.autonomyRule}';
  technicalUser  @title: '{i18n>agent.technicalUser}';
  allowedActions @title: '{i18n>agent.allowedActions}';
  companyCodes   @title: '{i18n>agent.companyCodes}';
};

annotate closeworkspace.ModelUsageStats with {
  run          @title: '{i18n>common.run}';
  consumer     @title: '{i18n>modelUsage.consumer}';
  calls        @title: '{i18n>modelUsage.calls}';
  inputTokens  @title: '{i18n>modelUsage.inputTokens}';
  outputTokens @title: '{i18n>modelUsage.outputTokens}';
};

annotate closeworkspace.MappingEntries with {
  seqNo       @title: '{i18n>common.seqNo}';
  part        @title: '{i18n>mappingEntry.part}';
  counterpart @title: '{i18n>mappingEntry.counterpart}';
  statusText  @title: '{i18n>mappingEntry.statusText}';
};

annotate closeworkspace.Settings with {
  code  @title: '{i18n>setting.code}';
  value @title: '{i18n>setting.value}';
};
