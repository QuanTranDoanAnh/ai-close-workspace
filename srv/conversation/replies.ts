/**
 * Reply texts of the conversation handler (INT-01 Q5, Q7, D1, D2): the template reply of a started run, the replies
 * of a message that starts nothing, and the failure of a message whose classification failed. Every text is an i18n
 * key of srv/_i18n; figures in a reply come from the typed text, the defaults or run data, never from a model (R4).
 */
import type { TextRef } from '../policy/permission-check';
import type { StartDecision } from '../policy/start-scope';
import { isModelCallFailure } from '../orchestrator/model-calls';
import { RequestError } from '../orchestrator/request-error';
import { renderText, requestError } from '../orchestrator/texts';

const HTTP_BAD_GATEWAY = 502;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_GATEWAY_TIMEOUT = 504;

/** The F-11 causes with a conversation.failed text (D2). */
const CAUSES = new Set([
  'timeout',
  'callFailed',
  'answerInvalid',
  'serviceUnreachable',
  'deploymentNotFound',
  'modelNotAvailable',
  'resourceGroupNotAllowed',
  'startCheckFailed',
  'tooManyRequests',
  'requestBlocked',
  'replyFiltered',
  'hubNotConfigured',
]);

/** Status of a failed classification call by cause (D1); every other call failure is 502. */
const CALL_STATUS: Record<string, number> = { timeout: HTTP_GATEWAY_TIMEOUT, serviceUnreachable: HTTP_SERVICE_UNAVAILABLE };

/** The cause of a model text key: `model.timeout` is `timeout`; the start-time variant of a cause is the cause. */
function causeOf(key: string): string | undefined {
  const cause = key.replace(/^model\./, '').replace(/AtStart$/, '');
  return key.startsWith('model.') && CAUSES.has(cause) ? cause : undefined;
}

/** The conversation text of a model failure; an unknown cause reads as a failed call. */
function failedText(text: TextRef): TextRef {
  const cause = causeOf(text.key);
  return cause === undefined
    ? { key: 'conversation.failed.callFailed', args: [text.key] }
    : { key: `conversation.failed.${cause}`, args: text.args };
}

/**
 * A refusal of the model port at start (hub not configured, readiness check): the F-11 status, reworded for a
 * message (D2). Other refusals, such as an invalid SCRIPTED setting, pass unchanged.
 */
export function portRefusal(error: unknown): unknown {
  if (!(error instanceof RequestError) || error.text === undefined || causeOf(error.text.key) === undefined) {
    return error;
  }
  return requestError(error.status, failedText(error.text), error);
}

/** A failed classification call (R7): 504 timeout, 503 unreachable, 502 otherwise, with the cause text (D1, D2). */
export function classificationFailure(error: unknown): unknown {
  if (!isModelCallFailure(error)) {
    return error;
  }
  const text = failedText(error.text);
  const cause = causeOf(error.text.key) ?? 'callFailed';
  return requestError(CALL_STATUS[cause] ?? HTTP_BAD_GATEWAY, text, error);
}

/** The first assistant reply of a started run: what was started and which values were assumed (Q7, AC-8 to AC-11). */
export function runStartedReply(decision: Extract<StartDecision, { kind: 'START' }>): string {
  const { companyCode, fiscalPeriod, assumed } = decision;
  const started = renderText({ key: 'conversation.runStarted', args: [fiscalPeriod, companyCode] });
  let assumption: TextRef | undefined;
  if (assumed.companyCode && assumed.fiscalPeriod) {
    assumption = { key: 'conversation.assumedBoth', args: [companyCode, fiscalPeriod] };
  } else if (assumed.companyCode) {
    assumption = { key: 'conversation.assumedCompanyCode', args: [companyCode] };
  } else if (assumed.fiscalPeriod) {
    assumption = { key: 'conversation.assumedPeriod', args: [fiscalPeriod] };
  }
  return assumption === undefined ? started : `${started} ${renderText(assumption)}`;
}

/** The reply to a close request the start decision refused (Q3, Q9; R9). */
export function refusalReply(decision: Exclude<StartDecision, { kind: 'START' }>): string {
  switch (decision.reason) {
    case 'COMPANY_CODE':
      return renderText({ key: 'conversation.companyCodeNotClosable', args: [decision.companyCode, decision.closableCompanyCode] });
    case 'PERIOD':
      return renderText({ key: 'conversation.periodNotClosable', args: [decision.fiscalPeriod, decision.closableFiscalPeriod] });
    case 'UNFINISHED_RUN':
      return renderText({ key: 'conversation.runNotFinished', args: [decision.title] });
  }
}
