import cds from '@sap/cds';
import { startMockModel } from './server';

const LOG = cds.log('mock-model');
const DEFAULT_PORT = 4006;

/** The port from the command-line argument `--port <n>`, or 4006. */
function portFromArguments(args: string[]): number {
  const index = args.indexOf('--port');
  if (index < 0) {
    return DEFAULT_PORT;
  }
  const port = Number(args[index + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`--port needs a port number, got '${args[index + 1] ?? ''}'`);
  }
  return port;
}

/** The scenario from the command-line argument `--scenario <name>`, or none. */
function scenarioFromArguments(args: string[]): string | undefined {
  const index = args.indexOf('--scenario');
  if (index < 0) {
    return undefined;
  }
  const scenario = args[index + 1];
  if (scenario === undefined || scenario.startsWith('--')) {
    throw new Error('--scenario needs a scenario name');
  }
  return scenario;
}

/** Starts the mock with delays on unless `--no-delay` is given; any problem ends the process with exit code 1. */
async function main(args: string[]): Promise<void> {
  const scenario = scenarioFromArguments(args);
  const delays = !args.includes('--no-delay');
  const model = await startMockModel({ port: portFromArguments(args), scenario, delays });
  LOG.info(`mock model service started at ${model.url}, scenario ${scenario ?? 'none'}, delays ${delays ? 'on' : 'off'}`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  LOG.error(`mock model service could not start: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
