using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service GovernanceService {
  @readonly entity Agents          as projection on closeworkspace.Agents;
  @readonly entity ModelUsageStats as projection on closeworkspace.ModelUsageStats;
  @readonly entity TraceEvents     as projection on closeworkspace.TraceEvents;
  @readonly entity Runs            as projection on closeworkspace.Runs;
}
