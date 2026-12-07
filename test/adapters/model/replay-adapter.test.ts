import fs from 'node:fs';
import path from 'node:path';
import type { StoredResponse } from '../../../srv/adapters/model/replay.adapter';
import { ReplayModelAdapter } from '../../../srv/adapters/model/replay.adapter';
import type { ClassificationRequest, ModelCallKey, ToolSelectionRequest, TranscriptEntry } from '../../../srv/ports/model.port';
import { CLOSE_PHRASINGS, OUT_OF_SCOPE_PHRASINGS, STORYLINE_GOAL, TYPED_APPROVAL } from '../../fixtures/classification-phrasings';
import { MESSAGE_EXAMPLES_FILE, readMessageExamples } from '../../helpers/conversation';
import { ROOT } from '../../helpers/model';
import { MATERIAL_DOCUMENTS, MESSAGE_INTENTS } from '../../helpers/scripted-model';

const FILE = path.join(ROOT, 'srv', 'adapters', 'model', 'storyline-responses.json');

/** The raw text of the stored storyline responses. */
function rawFile(): string {
  return fs.readFileSync(FILE, 'utf8');
}

/** The stored responses, whether the file holds a list or an object with a `responses` list. */
function storedResponses(): StoredResponse[] {
  const parsed: unknown = JSON.parse(rawFile());
  const list = Array.isArray(parsed) ? parsed : (parsed as { responses?: unknown }).responses;
  if (!Array.isArray(list)) {
    throw new Error('storyline-responses.json holds no list of responses');
  }
  return list as StoredResponse[];
}

function keyText(response: { consumer: string; stepSeqNo: number; callNo: number }): string {
  return `${response.consumer}/${response.stepSeqNo}/${response.callNo}`;
}

function request(key: ModelCallKey, transcript: TranscriptEntry[] = []): ToolSelectionRequest {
  return { key, task: 'Post the accruals of the period.', tools: [], transcript, signal: new AbortController().signal };
}

const ACCRUALS_CALL_1: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1 };
const PHRASING_KEY: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 5 };

/** The model content of every stored response: selection and phrasing, not the recording marker (decision 1). */
function modelContent(): string {
  return JSON.stringify(storedResponses().map((response) => ({ selection: response.selection, phrasing: response.phrasing })));
}

/** Stored responses in the recorded form of F-10, with given tokens and a prompt hash that matches no request. */
function recordedEntries(): StoredResponse[] {
  const recording = { model: 'stand-in-model', recordedOn: '2026-12-06' };
  return [
    {
      consumer: 'ACCRUALS',
      stepSeqNo: 2,
      callNo: 1,
      recording,
      promptHash: 'a'.repeat(64),
      inputTokens: 1234,
      outputTokens: 56,
      selection: { kind: 'TOOL_CALLS', calls: [{ tool: 'listUninvoicedReceipts', input: {} }] },
    },
    {
      consumer: 'ACCRUALS',
      stepSeqNo: 2,
      callNo: 5,
      recording,
      promptHash: 'b'.repeat(64),
      inputTokens: 310,
      outputTokens: 12,
      phrasing: '{amount} EUR is above {limit} EUR',
    },
  ] as unknown as StoredResponse[];
}
const ACCRUALS_CALL_3: ModelCallKey = { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 3 };

/** The eight seeded receipt amounts, in the stored form and in the formatted form. */
const AMOUNTS = ['25000.00', '4800.00', '7350.00', '9900.00', '12750.00', '3260.00', '18600.00', '48200.00'];
const FORMATTED = ['25,000.00', '4,800.00', '7,350.00', '9,900.00', '12,750.00', '3,260.00', '18,600.00', '48,200.00'];

describe('stored storyline responses (srv/adapters/model/storyline-responses.json)', () => {
  it('identifies every stored response by agent, step number and call number (F-05 AC-11)', () => {
    for (const response of storedResponses()) {
      expect(typeof response.consumer).toBe('string');
      expect(Number.isInteger(response.stepSeqNo)).toBe(true);
      expect(Number.isInteger(response.callNo)).toBe(true);
    }
  });

  it('marks every stored response as a hand-written placeholder to be replaced in F-10 (F-05 AC-11)', () => {
    const placeholders = storedResponses().map((response) => String(response.placeholder ?? ''));
    expect(placeholders.length).toBeGreaterThan(0);
    for (const placeholder of placeholders) {
      expect(placeholder).toMatch(/F-10/);
    }
  });

  it('holds each key once (F-05 AC-11)', () => {
    const keys = storedResponses().map(keyText);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('holds exactly the six responses of steps 1 and 2 (F-05 AC-11)', () => {
    expect(storedResponses().map(keyText).sort()).toEqual(
      ['ACCRUALS/2/1', 'ACCRUALS/2/2', 'ACCRUALS/2/3', 'ACCRUALS/2/4', 'CLOSING_ADVISOR/1/1', 'CLOSING_ADVISOR/1/2'].sort(),
    );
  });

  it('builds all eight entries by material document reference in one batch in accruals call 2 (F-05 AC-11, R4)', () => {
    const call2 = storedResponses().find((response) => keyText(response) === 'ACCRUALS/2/2');
    expect(call2?.selection).toEqual({
      kind: 'TOOL_CALLS',
      calls: MATERIAL_DOCUMENTS.map((materialDocument) => ({ tool: 'buildAccrualEntry', input: { materialDocument } })),
    });
  });

  it('requests all eight postings by material document reference in one batch in accruals call 3 (F-05 AC-11, R4)', () => {
    const call3 = storedResponses().find((response) => keyText(response) === 'ACCRUALS/2/3');
    expect(call3?.selection).toEqual({
      kind: 'TOOL_CALLS',
      calls: MATERIAL_DOCUMENTS.map((materialDocument) => ({ tool: 'requestPosting', input: { materialDocument } })),
    });
  });

  it('contains no date in the model content (F-05 AC-23, F-10 AC-18, R4)', () => {
    expect(modelContent()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it.each(AMOUNTS.map((amount, i) => [amount, FORMATTED[i] ?? amount]))(
    'contains neither %s nor %s, an amount of a seeded receipt, in the model content (F-05 AC-24, F-10 AC-18, R4)',
    (amount, formatted) => {
      expect(modelContent()).not.toContain(amount);
      expect(modelContent()).not.toContain(formatted);
    },
  );

  it.each(['51000000', '21900000', '1010', '1710'])(
    'contains no account or company code %s in the model content (F-05 AC-24, F-10 AC-18, R4)',
    (value) => {
      expect(modelContent()).not.toContain(value);
    },
  );

  it('refers in tool inputs only to material documents 5000002001 to 5000002008 of earlier tool results (F-10 AC-18, R4)', () => {
    const inputs = storedResponses().flatMap((response) =>
      response.selection?.kind === 'TOOL_CALLS' ? response.selection.calls.map((call) => call.input) : [],
    );
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      const values = Object.entries((input ?? {}) as Record<string, unknown>);
      for (const [name, value] of values) {
        expect([name, MATERIAL_DOCUMENTS.includes(String(value))]).toEqual(['materialDocument', true]);
      }
    }
  });
});

describe('ReplayModelAdapter (AD-07; decisions 3 and 4)', () => {
  it('answers accruals call 1 with the stored read of the receipts (F-05 AC-11)', async () => {
    const response = await new ReplayModelAdapter().selectTools(request(ACCRUALS_CALL_1));
    expect(response.value).toEqual({ kind: 'TOOL_CALLS', calls: [{ tool: 'listUninvoicedReceipts', input: {} }] });
  });

  it('returns the same selection for the same key whatever the transcript holds (F-05 AC-12)', async () => {
    const adapter = new ReplayModelAdapter();
    const first = await adapter.selectTools(
      request(ACCRUALS_CALL_3, [{ role: 'TOOL_RESULT', tool: 'requestPosting', output: { documentNumber: '0100000001' } }]),
    );
    const second = await adapter.selectTools(
      request(ACCRUALS_CALL_3, [{ role: 'TOOL_RESULT', tool: 'requestPosting', output: { documentNumber: '0100000009' } }]),
    );
    expect(second.value).toEqual(first.value);
  });

  it('returns the stored token counts of the entry with its selection (F-10 AC-20)', async () => {
    const adapter = new ReplayModelAdapter(recordedEntries());
    const response = await adapter.selectTools(request(ACCRUALS_CALL_1));
    expect([response.inputTokens, response.outputTokens]).toEqual([1234, 56]);
  });

  it('returns the stored token counts also when the prompt hash of the call differs from the recorded one (F-10 AC-20, Q10)', async () => {
    const adapter = new ReplayModelAdapter(recordedEntries());
    const response = await adapter.selectTools(
      request(ACCRUALS_CALL_1, [{ role: 'TOOL_RESULT', tool: 'requestPosting', output: { documentNumber: '0100000009' } }]),
    );
    expect([response.inputTokens, response.outputTokens]).toEqual([1234, 56]);
  });

  it('returns the stored token counts of a recorded phrasing (F-10 AC-20)', async () => {
    const adapter = new ReplayModelAdapter(recordedEntries());
    const response = await adapter.phrase({
      key: PHRASING_KEY,
      instruction: 'State that the amount is above the auto-post limit.',
      placeholders: ['amount', 'limit'],
      signal: new AbortController().signal,
    });
    expect(response).toEqual({ value: '{amount} EUR is above {limit} EUR', inputTokens: 310, outputTokens: 12 });
  });

  it('returns 0 tokens for a hand-written entry of the F-05 form, which it still accepts (F-10 AC-20)', async () => {
    const adapter = new ReplayModelAdapter([
      { consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 1, placeholder: 'Hand-written test entry.', selection: { kind: 'FINAL' } },
    ]);
    const response = await adapter.selectTools(request(ACCRUALS_CALL_1));
    expect([response.inputTokens, response.outputTokens]).toEqual([0, 0]);
  });

  it('rejects a key without stored response as a replay miss naming agent, step 2 and call 3 (F-05 AC-14, R7)', async () => {
    const withoutCall3 = storedResponses().filter((response) => keyText(response) !== 'ACCRUALS/2/3');
    const failure: unknown = await new ReplayModelAdapter(withoutCall3).selectTools(request(ACCRUALS_CALL_3)).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ text: { key: 'model.replayMiss' } });
    expect((failure as { text: { args: string[] } }).text.args).toEqual(expect.arrayContaining(['ACCRUALS', '2', '3']));
  });

  it('rejects call 5 of the accruals step without falling back to another stored response (F-05 AC-14, R7)', async () => {
    const failure: unknown = await new ReplayModelAdapter().selectTools(request({ consumer: 'ACCRUALS', stepSeqNo: 2, callNo: 5 })).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ text: { key: 'model.replayMiss' } });
  });
});

const CONVERSATION_KEY: ModelCallKey = { consumer: 'CONVERSATION', stepSeqNo: 1, callNo: 1 };

function classification(text: string): ClassificationRequest {
  return { key: CONVERSATION_KEY, text, intents: [...MESSAGE_INTENTS], signal: new AbortController().signal };
}

describe('shared example list of the classification (srv/adapters/model/message-examples.json; INT-01 Q4, D10)', () => {
  it('holds a note, a threshold, stored token counts and the examples, nothing else (INT-01 AC-29, R4)', () => {
    expect(Object.keys(JSON.parse(fs.readFileSync(MESSAGE_EXAMPLES_FILE, 'utf8')) as object).sort()).toEqual([
      'examples',
      'note',
      'threshold',
      'tokens',
    ]);
  });

  it('holds a threshold above 0 and at most 1 (INT-01 Q4)', () => {
    const { threshold } = readMessageExamples();
    expect([threshold > 0, threshold <= 1]).toEqual([true, true]);
  });

  it('holds examples for all eight message intents (INT-01 Q4; architecture 5.2)', () => {
    expect([...new Set(readMessageExamples().examples.map((example) => example.intent))].sort()).toEqual([...MESSAGE_INTENTS].sort());
  });

  it('gives every example exactly an intent of the list and a non-empty text (INT-01 AC-29, R4)', () => {
    for (const example of readMessageExamples().examples) {
      expect(Object.keys(example).sort()).toEqual(['intent', 'text']);
      expect(MESSAGE_INTENTS).toContain(example.intent);
      expect(example.text.trim()).not.toBe('');
    }
  });

  it('stores fixed token counts above 0 for a scripted classification (INT-01 D10, R13)', () => {
    const { tokens } = readMessageExamples();
    expect([
      Number.isInteger(tokens.inputTokens) && tokens.inputTokens > 0,
      Number.isInteger(tokens.outputTokens) && tokens.outputTokens > 0,
    ]).toEqual([true, true]);
  });
});

describe('ReplayModelAdapter.classify (INT-01 Q4, T9, AD-07)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('classifies the storyline goal as START_CLOSE_RUN (INT-01 AC-4, AC-20, T9)', async () => {
    expect((await new ReplayModelAdapter().classify(classification(STORYLINE_GOAL))).value).toBe('START_CLOSE_RUN');
  });

  it('classifies "What is the weather in Hanoi tomorrow?" as OUT_OF_SCOPE (INT-01 AC-12, T9)', async () => {
    expect((await new ReplayModelAdapter().classify(classification('What is the weather in Hanoi tomorrow?'))).value).toBe('OUT_OF_SCOPE');
  });

  it('classifies the typed approval neither as a start nor as out of scope (INT-01 AC-13, R11)', async () => {
    const { value } = await new ReplayModelAdapter().classify(classification(TYPED_APPROVAL));
    expect(['START_CLOSE_RUN', 'OUT_OF_SCOPE']).not.toContain(value);
  });

  it('answers with an intent and the token counts only: no company code, period or other value (INT-01 AC-29, Q2, R4)', async () => {
    const response = await new ReplayModelAdapter().classify(classification(STORYLINE_GOAL));
    expect(Object.keys(response).sort()).toEqual(['inputTokens', 'outputTokens', 'value']);
    expect(typeof response.value).toBe('string');
  });

  it('reports the stored token counts of the example list (INT-01 D10, R13)', async () => {
    const response = await new ReplayModelAdapter().classify(classification(STORYLINE_GOAL));
    expect({ inputTokens: response.inputTokens, outputTokens: response.outputTokens }).toEqual(readMessageExamples().tokens);
  });

  it('gives the same answer for the same text (INT-01 T9)', async () => {
    const adapter = new ReplayModelAdapter();
    const first = await adapter.classify(classification(STORYLINE_GOAL));
    const second = await adapter.classify(classification(STORYLINE_GOAL));
    expect(second).toEqual(first);
  });

  it('classifies without any network access (INT-01 AC-20, TEST-04, G7)', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    await new ReplayModelAdapter().classify(classification(STORYLINE_GOAL));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(CLOSE_PHRASINGS.map((phrasing) => phrasing.text))(
    'classifies the close phrasing "%s" as START_CLOSE_RUN in scripted mode (INT-01 AC-27, T9)',
    async (text) => {
      expect((await new ReplayModelAdapter().classify(classification(text))).value).toBe('START_CLOSE_RUN');
    },
  );

  it.each(OUT_OF_SCOPE_PHRASINGS)('classifies "%s" as OUT_OF_SCOPE in scripted mode (INT-01 AC-27, T9)', async (text) => {
    expect((await new ReplayModelAdapter().classify(classification(text))).value).toBe('OUT_OF_SCOPE');
  });
});
