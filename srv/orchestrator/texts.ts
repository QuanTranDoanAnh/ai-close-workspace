import cds from '@sap/cds';
import type { TextRef } from '../policy/permission-check';
import { RequestError } from './request-error';

/** Renders a text of srv/_i18n/i18n.properties with its placeholders, in the locale of the current request (I18N-08, I18N-09). */
export function renderText(text: TextRef): string {
  const rendered = cds.i18n.bundle4('i18n').at(text.key, text.args);
  return rendered ?? [text.key, ...text.args].join(' ');
}

/** A RequestError with the rendered text as message. */
export function requestError(status: number, text: TextRef, cause?: unknown): RequestError {
  return new RequestError(status, renderText(text), cause === undefined ? undefined : { cause });
}
