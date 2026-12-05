/** A refused or failed request: the message is the rendered plain-language cause, the status its HTTP status (SRV-14). */
export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'RequestError';
    this.status = status;
  }
}
