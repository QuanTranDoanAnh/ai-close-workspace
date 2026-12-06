/**
 * Custom server (F-10 decision 9): starts the built-in CAP server, then applies the SCRIPTED override of the active
 * profile. Does nothing more when the profile sets no closeworkspace.scripted. A rejected override stops the start.
 */
import type { Server } from 'node:http';
import cds from '@sap/cds';
import { applyScriptedOverride } from './orchestrator/scripted-override';

/** The built-in server of CAP; its typing is only `Function`. */
const builtInServer = cds.server as (options: object) => Promise<Server>;

export default async function server(options: object): Promise<Server> {
  const httpServer = await builtInServer(options);
  await applyScriptedOverride();
  return httpServer;
}
