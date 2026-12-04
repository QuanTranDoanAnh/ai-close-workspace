import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import cds from '@sap/cds';
import type { StatementLine } from './statement-lines';
import { loadStatementLines, selectStatementLines } from './statement-lines';

const LOG = cds.log('mock-bank');
const HOST = '127.0.0.1';
const ROUTE = '/statement-lines';
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DEFAULT_DATA_FILE = path.join(__dirname, '..', 'db', 'data', 'sim-BankLines.csv');

export interface MockBankOptions {
  port: number;
  dataFile?: string;
}

/** A running mock bank: its base URL and a way to stop it. */
export interface MockBank {
  url: string;
  close(): Promise<void>;
}

function answer(response: http.ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  if (body === undefined) {
    response.writeHead(status, headers);
    response.end();
    return;
  }
  response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
}

function isTimestamp(value: string): boolean {
  return ISO_TIMESTAMP.test(value) && !Number.isNaN(new Date(value).getTime());
}

/** Answers one request according to the interface of F-03 open question 2. */
function handle(lines: StatementLine[], request: http.IncomingMessage, response: http.ServerResponse): number {
  const url = new URL(request.url ?? '/', `http://${HOST}`);
  if (url.pathname !== ROUTE) {
    answer(response, 404, { error: 'not found' });
    return 404;
  }
  if (request.method !== 'GET') {
    answer(response, 405, undefined, { Allow: 'GET' });
    return 405;
  }
  const companyCode = url.searchParams.get('companyCode');
  const since = url.searchParams.get('since') ?? undefined;
  if (!companyCode) {
    answer(response, 400, { error: 'companyCode is required' });
    return 400;
  }
  if (since !== undefined && !isTimestamp(since)) {
    answer(response, 400, { error: 'since must be an ISO 8601 timestamp' });
    return 400;
  }
  answer(response, 200, selectStatementLines(lines, companyCode, since));
  return 200;
}

/** Starts the mock bank on 127.0.0.1; port 0 takes a free port. Loads the statement lines once at start. */
export async function startMockBank(options: MockBankOptions): Promise<MockBank> {
  const lines = loadStatementLines(options.dataFile ?? DEFAULT_DATA_FILE, new Date().toISOString());
  const server = http.createServer((request, response) => {
    const status = handle(lines, request, response);
    LOG.info(`${request.method ?? ''} ${(request.url ?? '').split('?')[0]} answered ${status}`);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const url = `http://${HOST}:${port}`;
  LOG.info(`serving ${lines.length} statement lines at ${url}${ROUTE}`);
  return {
    url,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          LOG.info('stopped');
          resolve();
        });
      }),
  };
}
