/**
 * SCRIPTED override of the mock-model profile (F-10 Q12, decision 9): at server start the setting SCRIPTED takes
 * the value of cds.env.closeworkspace.scripted. Without that value nothing changes; the seed stays "true".
 */
import cds from '@sap/cds';

const LOG = cds.log('orchestrator');
const SETTINGS = 'closeworkspace.Settings';
const ALLOWED = new Set(['true', 'false']);

/** The profile value of closeworkspace.scripted, or undefined when the profile sets none. */
function profileValue(): unknown {
  const section = (cds.env as unknown as Record<string, unknown>).closeworkspace;
  if (section === null || typeof section !== 'object') {
    return undefined;
  }
  return (section as Record<string, unknown>).scripted;
}

/** Writes the profile value of closeworkspace.scripted to the setting SCRIPTED; rejects a value other than true or false. */
export async function applyScriptedOverride(): Promise<void> {
  const value = profileValue();
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'string' || !ALLOWED.has(value)) {
    throw new Error(`closeworkspace.scripted must be "true" or "false", not ${JSON.stringify(value)}`);
  }
  await cds.run(cds.ql.UPDATE.entity(SETTINGS).set({ value }).where({ code: 'SCRIPTED' }));
  LOG.info(`setting SCRIPTED set to ${value} from profile value closeworkspace.scripted`);
}
