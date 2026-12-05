/**
 * The failure of a tool call (R7): a plain-language text, either as a service text key or already rendered.
 * A denial by the permission check is marked, because the check has traced it already (R9; F-04 AC-15).
 */
import type { TextRef } from '../ports/agent.port';

export class ToolError extends Error {
  readonly text: TextRef | string;
  readonly isDenial: boolean;

  constructor(text: TextRef | string, options: { isDenial?: boolean; cause?: unknown } = {}) {
    super(typeof text === 'string' ? text : `${text.key} ${text.args.join(' ')}`.trim(), { cause: options.cause });
    this.name = 'ToolError';
    this.text = text;
    this.isDenial = options.isDenial ?? false;
  }
}
