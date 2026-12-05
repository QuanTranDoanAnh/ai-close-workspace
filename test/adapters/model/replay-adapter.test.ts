import fs from 'node:fs';
import path from 'node:path';
import type { StoredResponse } from '../../../srv/adapters/model/replay.adapter';
import { ReplayModelAdapter } from '../../../srv/adapters/model/replay.adapter';
import type { ModelCallKey, ToolSelectionRequest, TranscriptEntry } from '../../../srv/ports/model.port';
import { ROOT } from '../../helpers/model';
import { MATERIAL_DOCUMENTS } from '../../helpers/scripted-model';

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

  it('contains no date (F-05 AC-23, R4)', () => {
    expect(rawFile()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it.each(AMOUNTS.map((amount, i) => [amount, FORMATTED[i] ?? amount]))(
    'contains neither %s nor %s, an amount of a seeded receipt (F-05 AC-24, R4)',
    (amount, formatted) => {
      expect(rawFile()).not.toContain(amount);
      expect(rawFile()).not.toContain(formatted);
    },
  );

  it.each(['51000000', '21900000', '1010'])('contains no account or company code %s (F-05 AC-24, R4)', (value) => {
    expect(rawFile()).not.toContain(value);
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

  it('reports 0 input and 0 output tokens (F-05 AC-32)', async () => {
    const response = await new ReplayModelAdapter().selectTools(request(ACCRUALS_CALL_1));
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
