import type { TextRef } from '../policy/permission-check';

/**
 * A refused or failed request: the message is the rendered plain-language cause, the status its HTTP status (SRV-14).
 * `text` is the unrendered text, when known, so that a caller can reword the cause for its own context (INT-01 D2).
 */
export class RequestError extends Error {
  readonly status: number;
  readonly text?: TextRef;

  constructor(status: number, message: string, options?: { cause?: unknown; text?: TextRef }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'RequestError';
    this.status = status;
    this.text = options?.text;
  }
}
