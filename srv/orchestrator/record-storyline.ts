/**
 * Command line entry of the recording procedure (F-10 tasks 8 and 10; docs/work/F-10/recording-procedure.md).
 * Run by the user under the local hybrid binding:
 *
 *   npx cds bind --exec --profile hybrid -- npm run record:storyline -- --report <file> [--write]
 *
 * It deploys the model and the seed to in-memory SQLite (a freshly loaded seed every time), uses the fixed clock
 * 2026-10-31T10:00:00Z, builds the live adapter from the hub configuration, runs steps 1 and 2, writes the run report
 * to --report, writes the stored responses only with --write and only when the storyline outcome holds, and exits
 * with 1 when the outcome was not reached.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import cds from '@sap/cds';
import { OrchestrationModelAdapter } from '../adapters/model/orchestration.adapter';
import { hubConfiguration } from './hub-config';
import { recordStoryline } from './storyline-recording';

const LOG = cds.log('recording');

/** The fixed clock of the storyline (F-10 acceptance criteria). */
const STORYLINE_NOW = '2026-10-31T10:00:00Z';

/** cds.deploy as documented by CAP (`cds.deploy(model).to(db)`); @cap-js/cds-types does not declare it. */
type Deploy = (model: string) => { to: (db: unknown) => Promise<unknown> };

/** Model and seed on a fresh in-memory SQLite database. */
async function deployInMemory(): Promise<void> {
  cds.model = cds.compile.for.nodejs(await cds.load('*'));
  const db = await cds.connect.to('db', { kind: 'sqlite', credentials: { url: ':memory:' } });
  await (cds as unknown as { deploy: Deploy }).deploy('*').to(db);
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { report: { type: 'string' }, write: { type: 'boolean', default: false } },
    allowPositionals: false,
  });
  const hub = hubConfiguration();
  if (!hub.ok) {
    LOG.error(`the generative AI hub is not configured; missing: ${hub.missing.join(', ')}`);
    return 1;
  }
  await deployInMemory();
  const live = new OrchestrationModelAdapter(hub.config, hub.destination);
  const report = await recordStoryline({ live, now: () => STORYLINE_NOW, write: values.write });
  if (values.report !== undefined) {
    const file = path.resolve(values.report);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    LOG.info(`run report written to ${file}`);
  }
  LOG.info(
    `model ${report.model}: outcome ${report.outcomeHolds ? 'reached' : 'NOT reached'}, ` +
      `${report.calls.length} model calls, ${report.elapsedMs} ms to the end of steps 1 and 2, ` +
      `stored responses ${report.written ? 'written' : 'unchanged'}`,
  );
  for (const deviation of report.deviations) {
    LOG.warn(`deviation ${deviation.check}: expected ${deviation.expected}, actual ${deviation.actual}`);
  }
  return report.outcomeHolds ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    LOG.error('the recording run ended with an error:', error);
    process.exitCode = 1;
  },
);
