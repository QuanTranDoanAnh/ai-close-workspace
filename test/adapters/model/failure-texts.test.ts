import fs from 'node:fs';
import path from 'node:path';
import cds from '@sap/cds';
import { z } from 'zod';
import { OrchestrationModelAdapter } from '../../../srv/adapters/model/orchestration.adapter';
import { accrualsAgent } from '../../../srv/agents/accruals/accruals.agent';
import { renderText } from '../../../srv/orchestrator/texts';
import type { ToolSelectionRequest } from '../../../srv/ports/model.port';
import { unusedLocalUrl } from '../../helpers/http-stand-in';
import type { HubReply } from '../../helpers/hub-stand-in';
import {
  HUB_CONFIG,
  httpErrorReply,
  inputFilteredReply,
  malformedReply,
  outputFilteredReply,
  startHubStandIn,
} from '../../helpers/hub-stand-in';
import { ROOT } from '../../helpers/model';

cds.test(ROOT);

/**
 * F-11 tests of the plain-language text per cause (Q5; plan, live adapter failure mapping and texts): each cause of
 * a failed model call or a refused start has its own i18n text with a text-type comment; any other status keeps
 * "The model call failed (<status>)"; no text names the hub, a mock or a simulation (AC-30).
 */

const I18N_FILE = path.join(ROOT, 'srv', '_i18n', 'i18n.properties');

function selection(): ToolSelectionRequest {
  return {
    key: { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1 },
    task: accrualsAgent.task,
    tools: accrualsAgent.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.input) as Record<string, unknown>,
    })),
    transcript: [],
    signal: new AbortController().signal,
  };
}

/** The text the live adapter gives a failed call answered with `reply`. */
async function failureTextOf(reply: HubReply): Promise<{ key: string; args: string[] } | undefined> {
  const hub = await startHubStandIn({ replies: { ACCRUALS: [reply] } });
  try {
    const failure = await new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination).selectTools(selection()).then(
      () => undefined,
      (error: unknown) => error,
    );
    return (failure as { text?: { key: string; args: string[] } } | undefined)?.text;
  } finally {
    await hub.close();
  }
}

/** The causes of a failed model call (scope list) and the reply that provokes each, with the expected key. */
const CALL_CAUSES: [string, () => HubReply, string][] = [
  ['too many requests (429)', () => httpErrorReply(429), 'model.tooManyRequests'],
  ['the request was blocked (400 input filter)', () => inputFilteredReply(), 'model.requestBlocked'],
  ['the reply was blocked (200 content_filter)', () => outputFilteredReply(), 'model.replyFiltered'],
  ['the reply could not be read (malformed arguments)', () => malformedReply('buildAccrualEntry'), 'model.answerInvalid'],
];

/** Every cause key of the scope list: the call causes, the timeout, the unreachable service, and the five start causes. */
const CAUSE_KEYS = [
  'model.tooManyRequests',
  'model.requestBlocked',
  'model.replyFiltered',
  'model.answerInvalid',
  'model.serviceUnreachable',
  'model.timeout',
  'model.deploymentNotFound',
  'model.resourceGroupNotAllowed',
  'model.modelNotAvailable',
  'model.serviceUnreachableAtStart',
  'model.startCheckFailed',
];

/** Neutral sample arguments per key, to render each text without words of their own. */
const SAMPLE_ARGS: Record<string, string[]> = {
  'model.timeout': ['15'],
  'model.deploymentNotFound': ['deployment-a'],
  'model.resourceGroupNotAllowed': ['deployment-a', 'group-b'],
  'model.modelNotAvailable': ['model-c', 'deployment-a'],
  'model.startCheckFailed': ['500'],
};

describe('live adapter: a text per cause of a failed model call (F-11 AC-30)', () => {
  it.each(CALL_CAUSES)('gives the cause "%s" its own text (F-11 AC-30, R7)', async (_cause, reply, key) => {
    expect((await failureTextOf(reply()))?.key).toBe(key);
  });

  it('gives an unreachable model service the text that it could not be reached (F-11 AC-30, R7)', async () => {
    const adapter = new OrchestrationModelAdapter({ ...HUB_CONFIG }, { url: await unusedLocalUrl() });
    const failure = await adapter.selectTools(selection()).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect((failure as { text?: { key?: unknown } } | undefined)?.text?.key).toBe('model.serviceUnreachable');
  });

  it('gives status 502, outside the cause list, the text "The model call failed (502)" (F-11 AC-30, R7)', async () => {
    const text = await failureTextOf(httpErrorReply(502));
    expect(text).toEqual({ key: 'model.callFailed', args: ['502'] });
    expect(renderText(text ?? { key: '', args: [] })).toMatch(/^The model call failed \(502\)/);
  });
});

describe('texts of the causes (F-11 AC-30, I18N rules)', () => {
  const lines = fs.readFileSync(I18N_FILE, 'utf8').split(/\r?\n/);

  it('gives every cause a key of its own (F-11 AC-30)', () => {
    expect(new Set(CAUSE_KEYS).size).toBe(CAUSE_KEYS.length);
  });

  it.each(CAUSE_KEYS)('has the text %s with a #YMSG text-type comment on the line above (F-11 AC-30)', (key) => {
    const index = lines.findIndex((line) => line.startsWith(`${key}=`));
    expect([index >= 1, (lines[index - 1] ?? '').startsWith('#YMSG:')]).toEqual([true, true]);
  });

  it.each(CAUSE_KEYS)('names no SAP AI Core, hub, mock or simulation in the rendered text %s (F-11 AC-30, intent 11)', (key) => {
    const rendered = renderText({ key, args: SAMPLE_ARGS[key] ?? [] });
    expect([rendered === key, /SAP|AI Core|\bhub\b|mock|simulat/i.test(rendered)]).toEqual([false, false]);
  });

  it('gives the readiness refusals texts that say the run did not start (F-11 AC-9, AC-10, AC-12, AC-27)', () => {
    const starts = [
      'model.deploymentNotFound',
      'model.resourceGroupNotAllowed',
      'model.modelNotAvailable',
      'model.serviceUnreachableAtStart',
      'model.startCheckFailed',
    ];
    expect(starts.filter((key) => !/the run did not start/.test(renderText({ key, args: SAMPLE_ARGS[key] ?? [] })))).toEqual([]);
  });
});
