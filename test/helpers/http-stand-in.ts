import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** Handles one request of a stand-in; a handler that never answers simulates a hanging service. */
export type StandInHandler = (request: http.IncomingMessage, response: http.ServerResponse) => void;

/** A local HTTP server on 127.0.0.1 that a test starts and stops itself (TEST-04). */
export interface StandIn {
  url: string;
  close(): Promise<void>;
}

/** Starts a stand-in on 127.0.0.1 on a free port (port 0) with the given handler. */
export async function startStandIn(handler: StandInHandler): Promise<StandIn> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/** Returns the address of a port on 127.0.0.1 that was opened and closed again, so nothing listens there. */
export async function unusedLocalUrl(): Promise<string> {
  const standIn = await startStandIn((_request, response) => response.end());
  await standIn.close();
  return standIn.url;
}

/** Answers every request with the given status and JSON body. */
export function answerJson(status: number, body: unknown): StandInHandler {
  return (_request, response) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };
}
