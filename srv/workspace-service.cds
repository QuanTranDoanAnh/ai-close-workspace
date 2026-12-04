using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service WorkspaceService {
  @readonly entity Runs            as projection on closeworkspace.Runs;
  @readonly entity Messages        as projection on closeworkspace.Messages;
  @readonly entity PlanSteps       as projection on closeworkspace.PlanSteps;
  @readonly entity AgentActions    as projection on closeworkspace.AgentActions;
  @readonly entity Proposals       as projection on closeworkspace.Proposals;
  @readonly entity Handoffs        as projection on closeworkspace.Handoffs;
  @readonly entity ScheduledChecks as projection on closeworkspace.ScheduledChecks;
  @readonly entity Signals         as projection on closeworkspace.Signals;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity MappingEntries  as projection on closeworkspace.MappingEntries;

  @(requires: 'Controller') action approve(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reject(proposalID : UUID)  returns Proposals;
  @(requires: 'Controller') action reverse(proposalID : UUID) returns Proposals;
  @(requires: 'Controller') action reopen(proposalID : UUID)  returns Proposals;
}
