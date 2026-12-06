import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cds from '@sap/cds';
import { OrchestrationModelAdapter } from '../../srv/adapters/model/orchestration.adapter';
import type { StoredResponse } from '../../srv/adapters/model/replay.adapter';
import { ReplayModelAdapter } from '../../srv/adapters/model/replay.adapter';
import { recordStoryline } from '../../srv/orchestrator/storyline-recording';
import {
  STORYLINE_DOCUMENTS,
  captureLog,
  documentsOfRun,
  hashOf,
  pendingProposals,
  runRow,
  startTestRun,
  stepStatuses,
} from '../helpers/agent-run';
import { NOW, setSetting } from '../helpers/close-run';
import type { HubStandIn, StoredEntry } from '../helpers/hub-stand-in';
import {
  AC7_TOKENS,
  HUB_CONFIG,
  STORED_RESPONSES_FILE,
  configureHub,
  httpErrorReply,
  keyText,
  readStoredEntries,
  repliesFromStored,
  startHubStandIn,
} from '../helpers/hub-stand-in';
import { ROOT } from '../helpers/model';
import { cents } from '../helpers/seed';

const test = cds.test(ROOT);

/** An entry of a later agent that a recording of steps 1 and 2 must keep (plan task 8). */
const OTHER_ENTRY = {
  consumer: 'INTERCOMPANY',
  stepSeqNo: 3,
  callNo: 1,
  placeholder: 'Kept by the recording of steps 1 and 2.',
  selection: { kind: 'FINAL' },
};

/** A temporary copy of the stored responses plus one entry of another agent; the delivered file is never written. */
function temporaryCopy(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'f10-recording-'));
  const file = path.join(folder, 'storyline-responses.json');
  fs.writeFileSync(file, `${JSON.stringify([...readStoredEntries(STORED_RESPONSES_FILE), OTHER_ENTRY], null, 2)}\n`, 'utf8');
  return file;
}

/** The prompt hash logged for a key, from the model log lines of the recording run (F-05 AC-13 format). */
function loggedHash(lines: string[], entry: StoredEntry): string | undefined {
  const line = lines.find(
    (text) =>
      hashOf(text) !== undefined &&
      text.includes(entry.consumer) &&
      new RegExp(`\\bstep ${entry.stepSeqNo}\\b`).test(text) &&
      new RegExp(`\\bcall ${entry.callNo}\\b`).test(text),
  );
  return line === undefined ? undefined : hashOf(line);
}

function stepEntries(entries: StoredEntry[]): StoredEntry[] {
  return entries.filter((entry) => entry.consumer === 'CLOSING_ADVISOR' || entry.consumer === 'ACCRUALS');
}

describe('recordStoryline: a recording run whose accruals step fails (architecture 5.4)', () => {
  let hub: HubStandIn;
  let file: string;
  let before: string;
  let report: Awaited<ReturnType<typeof recordStoryline>>;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = configureHub();
    const replies = repliesFromStored();
    hub = await startHubStandIn({ replies: { ...replies, ACCRUALS: [httpErrorReply(500)] } });
    file = temporaryCopy();
    before = fs.readFileSync(file, 'utf8');
    const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
    report = await recordStoryline({ live, now: () => NOW, outputFile: file, write: true });
  });

  afterAll(async () => {
    await hub.close();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('leaves the stored responses byte for byte unchanged (F-10 AC-22)', () => {
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('reports that the run did not reach the storyline outcome (F-10 AC-22)', () => {
    expect(report.deviations.length).toBeGreaterThan(0);
  });
});

describe('recordStoryline: a recording run that reaches the storyline outcome (architecture 5.4)', () => {
  let hub: HubStandIn;
  let file: string;
  let logLines: string[];
  let report: Awaited<ReturnType<typeof recordStoryline>>;
  let written: StoredEntry[];
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = configureHub();
    hub = await startHubStandIn({ replies: repliesFromStored(), tokens: AC7_TOKENS });
    file = temporaryCopy();
    const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
    logLines = captureLog('model');
    report = await recordStoryline({ live, now: () => NOW, outputFile: file, write: true });
    jest.restoreAllMocks();
    written = readStoredEntries(file);
  });

  afterAll(async () => {
    await hub.close();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('reports no deviation from the storyline outcome (F-10 AC-23)', () => {
    expect(report.deviations).toEqual([]);
  });

  it('reports every call of the run with its key (F-10 AC-23, AC-35)', () => {
    expect(report.calls.map((call) => keyText(call.key)).sort()).toEqual(
      hub.requests
        .map((request) =>
          keyText({ consumer: request.consumer, stepSeqNo: request.consumer === 'CLOSING_ADVISOR' ? 1 : 2, callNo: request.callNo }),
        )
        .sort(),
    );
  });

  it('writes stored responses for exactly the calls the run made, keyed by consumer, step and call number (F-10 AC-23)', () => {
    const made = hub.requests.map((request) =>
      keyText({ consumer: request.consumer, stepSeqNo: request.consumer === 'CLOSING_ADVISOR' ? 1 : 2, callNo: request.callNo }),
    );
    expect(stepEntries(written).map(keyText).sort()).toEqual(made.sort());
  });

  it('writes the tokens the hub reported: 1,200 input and 85 output for each call (F-10 AC-23)', () => {
    for (const entry of stepEntries(written)) {
      expect([entry.inputTokens, entry.outputTokens]).toEqual([1200, 85]);
    }
  });

  it('writes for each call the prompt hash that the model log shows for it (F-10 AC-23)', () => {
    for (const entry of stepEntries(written)) {
      expect(entry.promptHash).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.promptHash).toBe(loggedHash(logLines, entry));
    }
  });

  it('marks each written response with the configured model and the recording date, not as hand-written (F-10 AC-23)', () => {
    for (const entry of stepEntries(written)) {
      expect(entry.recording?.model).toBe(HUB_CONFIG.modelName);
      expect(String(entry.recording?.recordedOn)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.placeholder).toBeUndefined();
    }
  });

  it('keeps the tool selections of the run in the written responses (F-10 AC-23, R4)', () => {
    const original = new Map(stepEntries(readStoredEntries(STORED_RESPONSES_FILE)).map((entry) => [keyText(entry), entry.selection]));
    for (const entry of stepEntries(written)) {
      expect(entry.selection).toEqual(original.get(keyText(entry)));
    }
  });

  it('keeps the stored responses of other agents (F-10 AC-23)', () => {
    expect(written.filter((entry) => keyText(entry) === 'INTERCOMPANY/3/1')).toEqual([OTHER_ENTRY]);
  });

  describe('then the written responses are replayed with SCRIPTED = true', () => {
    let runId: string;

    beforeAll(async () => {
      await test.data.reset();
      await setSetting('SCRIPTED', 'true');
      const replay = new ReplayModelAdapter(written as unknown as StoredResponse[]);
      ({ runId } = await startTestRun({ start: { modelAdapters: { replay, live: () => replay } } }));
    });

    it('gives the storyline outcome: steps, documents 0100000001 to 0100000007, the 48,200.00 EUR proposal, run waiting (F-10 AC-23, R1)', async () => {
      expect(await stepStatuses(runId)).toEqual(['DONE', 'NEEDS_DECISION', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED']);
      expect(await documentsOfRun(runId)).toEqual(STORYLINE_DOCUMENTS);
      expect((await pendingProposals(runId)).map((row) => cents(row.amount))).toEqual([4820000]);
      expect((await runRow(runId)).status).toBe('WAITING_FOR_DECISION');
    });
  });
});

describe('recordStoryline without write: a spike run (T3; Q8)', () => {
  let hub: HubStandIn;
  let file: string;
  let before: string;
  let report: Awaited<ReturnType<typeof recordStoryline>>;
  let restoreHub: () => void;

  beforeAll(async () => {
    await test.data.reset();
    await setSetting('SCRIPTED', 'false');
    restoreHub = configureHub();
    hub = await startHubStandIn({ replies: repliesFromStored(), tokens: AC7_TOKENS });
    file = temporaryCopy();
    before = fs.readFileSync(file, 'utf8');
    const live = new OrchestrationModelAdapter({ ...HUB_CONFIG }, hub.destination);
    report = await recordStoryline({ live, now: () => NOW, outputFile: file, write: false });
  });

  afterAll(async () => {
    await hub.close();
    restoreHub();
    await setSetting('SCRIPTED', 'true');
  });

  it('leaves the stored responses unchanged although the outcome holds (F-10 AC-35)', () => {
    expect(report.deviations).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('reports one entry per live call (F-10 AC-35)', () => {
    expect(report.calls).toHaveLength(hub.requests.length);
  });
});
