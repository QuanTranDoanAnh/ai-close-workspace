using { closeworkspace } from '../db/schema';

@requires: 'authenticated-user'
service DemoAdminService {
  entity Settings       as projection on closeworkspace.Settings;
  entity MappingEntries as projection on closeworkspace.MappingEntries;
}
