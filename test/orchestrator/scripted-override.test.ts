import cds from '@sap/cds';
import { applyScriptedOverride } from '../../srv/orchestrator/scripted-override';
import { setSetting } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import { readRows } from '../helpers/seed';

const test = cds.test(ROOT);

/** The value of setting SCRIPTED as stored. */
async function scripted(): Promise<unknown> {
  return (await readRows('closeworkspace.Settings', { code: 'SCRIPTED' }))[0]?.value;
}

/** Sets cds.env.closeworkspace for one test (undefined removes it) and returns the restore function. */
function profileValue(value: unknown): () => void {
  const env = cds.env as unknown as Record<string, unknown>;
  const previous = env.closeworkspace;
  env.closeworkspace = value === undefined ? undefined : { scripted: value };
  return () => {
    env.closeworkspace = previous;
  };
}

async function failureOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => undefined,
    (error: unknown) => error ?? new Error('rejected without a reason'),
  );
}

describe('applyScriptedOverride: SCRIPTED from the mock-model profile at server start (F-10 Q12, decision 9)', () => {
  let restore: () => void = () => undefined;

  beforeEach(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'true');
  });

  afterEach(async () => {
    restore();
    await setSetting('SCRIPTED', 'true');
  });

  it('leaves SCRIPTED true when no profile value is set, as in plain cds watch (F-10 AC-34, G7)', async () => {
    restore = profileValue(undefined);
    await applyScriptedOverride();
    expect(await scripted()).toBe('true');
  });

  it('sets SCRIPTED to false when the profile says false (F-10 AC-34)', async () => {
    restore = profileValue('false');
    await applyScriptedOverride();
    expect(await scripted()).toBe('false');
  });

  it('sets SCRIPTED to true when the profile says true (F-10 AC-34)', async () => {
    await setSetting('SCRIPTED', 'false');
    restore = profileValue('true');
    await applyScriptedOverride();
    expect(await scripted()).toBe('true');
  });

  it('rejects the profile value maybe and leaves SCRIPTED true (F-10 AC-34, Q4)', async () => {
    restore = profileValue('maybe');
    expect(await failureOf(applyScriptedOverride())).toBeDefined();
    expect(await scripted()).toBe('true');
  });
});
