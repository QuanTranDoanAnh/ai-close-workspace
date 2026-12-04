import cds from '@sap/cds';
import { startMockBank } from './server';

const LOG = cds.log('mock-bank');
const DEFAULT_PORT = 4005;

/** The port from the command-line argument `--port <n>`, or 4005. */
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

startMockBank({ port: portFromArguments(process.argv.slice(2)) }).then(
  (bank) => LOG.info(`mock bank started at ${bank.url}`),
  (error: unknown) => {
    LOG.error(`mock bank could not start: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
