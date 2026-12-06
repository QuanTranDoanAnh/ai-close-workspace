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

startMockModel({ port: portFromArguments(process.argv.slice(2)) }).then(
  (model) => LOG.info(`mock model service started at ${model.url}`),
  (error: unknown) => {
    LOG.error(`mock model service could not start: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
