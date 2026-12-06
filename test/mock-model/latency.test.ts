import http from 'node:http';
import type { MockModel } from '../../mock-model/server';
import { advanceTime, useFakeClock } from '../helpers/agent-run';
import {
  MOCK_CONFIG,
  MOCK_RUN_KEYS,
  completionPath,
  completionRequest,
  dataDelays,
  delayOf,
  sendCompletion,
  sleepRecorder,
  startMock,
} from '../helpers/mock-model';

/**
 * F-11 tests of the latency of the mock model service (Q3): a fixed delay per call key from its own data, the same on
 * every run, each under the 15-second call limit; switched off in tests. Delays are observed through a recording
 * `sleep` that resolves at once, or under fake timers, so that no test waits a real delay (AC-25).
 */

/** The delays of the data file, in the order of the six storyline keys. */
const STORYLINE_DELAYS = [1200, 800, 1500, 3200, 3800, 900];

describe('mock model data: delays per call key (F-11 AC-4, AC-5)', () => {
  it('states a delay for each of the six storyline keys: 1,200, 800, 1,500, 3,200, 3,800 and 900 ms (F-11 AC-4)', () => {
    const delays = dataDelays();
    expect(MOCK_RUN_KEYS.map((key) => delays[key])).toEqual(STORYLINE_DELAYS);
  });

  it('keeps every delay under the 15-second call limit (F-11 AC-4, R7)', () => {
    expect(Object.values(dataDelays()).filter((delay) => !(delay >= 0 && delay < 15000))).toEqual([]);
  });

  it('keeps accruals calls 1 to 3, up to the first decision point, under 45 seconds together (F-11 AC-5)', () => {
    const delays = dataDelays();
    const sum = ['ACCRUALS/2/1', 'ACCRUALS/2/2', 'ACCRUALS/2/3'].reduce((total, key) => total + (delays[key] ?? Infinity), 0);
    expect(sum).toBeLessThan(45000);
  });
});

describe('mock model service with delays on and a recording sleep (F-11 AC-4, AC-6)', () => {
  let mock: MockModel;
  let recorder: ReturnType<typeof sleepRecorder>;

  beforeAll(async () => {
    recorder = sleepRecorder();
    mock = await startMock({ port: 0, delays: true, sleep: recorder.sleep });
    for (const key of MOCK_RUN_KEYS) {
      await sendCompletion(mock.url, key);
    }
  });

  afterAll(async () => {
    await mock.close();
  });

  it('sleeps once per completion with exactly the delay of its key (F-11 AC-4)', () => {
    expect(recorder.calls).toEqual(STORYLINE_DELAYS);
  });

  it('records the delay of each answer under its key (F-11 AC-4)', () => {
    expect(mock.answers.map((answer) => [answer.key, delayOf(answer)])).toEqual(MOCK_RUN_KEYS.map((key, n) => [key, STORYLINE_DELAYS[n]]));
  });

  it('waits the same delay for the same key when it is sent again (F-11 AC-6)', async () => {
    const before = recorder.calls.length;
    await sendCompletion(mock.url, 'ACCRUALS/2/3');
    expect(recorder.calls.slice(before)).toEqual([3800]);
  });

  it('does not wait before a refused request (F-11 AC-9, AC-4)', async () => {
    const before = recorder.calls.length;
    await sendCompletion(mock.url, 'ACCRUALS/2/1', { deploymentId: 'unknown-deployment' });
    expect(recorder.calls.length).toBe(before);
  });
});

describe('mock model service with delays off (F-11 AC-7)', () => {
  it.each([
    ['delays false', false],
    ['no delays option', undefined],
  ])('never calls sleep with %s (F-11 AC-7)', async (_label, delays) => {
    const recorder = sleepRecorder();
    const mock = await startMock({ port: 0, delays, sleep: recorder.sleep });
    try {
      await sendCompletion(mock.url, 'ACCRUALS/2/1');
      expect(recorder.calls).toEqual([]);
    } finally {
      await mock.close();
    }
  });

  it('records the delay 0 for every answer (F-11 AC-7)', async () => {
    const mock = await startMock({ port: 0, delays: false });
    try {
      await sendCompletion(mock.url, 'ACCRUALS/2/1');
      expect(mock.answers.map(delayOf)).toEqual([0]);
    } finally {
      await mock.close();
    }
  });
});

/** Sends a completion request with node:http (no fetch timers) and reports when the answer arrives. */
function requestWithMarker(url: string, key: string): { answered: () => boolean; done: Promise<number> } {
  let arrived = false;
  const body = completionRequest(key);
  const done = new Promise<number>((resolve, reject) => {
    const request = http.request(
      `${url}${completionPath()}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'ai-resource-group': MOCK_CONFIG.resourceGroup,
          'content-length': Buffer.byteLength(body),
        },
      },
      (response) => {
        response.resume();
        response.on('end', () => {
          arrived = true;
          resolve(response.statusCode ?? 0);
        });
      },
    );
    request.on('error', reject);
    request.end(body);
  });
  return { answered: () => arrived, done };
}

/** Yields to real I/O (setImmediate is not faked) a number of times, so that sockets can deliver what is ready. */
async function flushIo(rounds = 20): Promise<void> {
  for (let round = 0; round < rounds; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Yields to real I/O until a fake timer is pending: the mock has received the request and started its delay. */
async function untilTimerPending(): Promise<void> {
  for (let round = 0; round < 10000 && jest.getTimerCount() === 0; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(jest.getTimerCount()).toBeGreaterThan(0);
}

describe('mock model service with delays on and the default sleep, under fake timers (F-11 AC-4, AC-25)', () => {
  let mock: MockModel;
  let atDelayMinusOne: boolean;
  let atDelay: boolean;

  beforeAll(async () => {
    mock = await startMock({ port: 0, delays: true });
    useFakeClock();
    try {
      const pending = requestWithMarker(mock.url, 'CLOSING_ADVISOR/1/1');
      // The fake clock counts from the moment the mock starts its delay: advancing before the request has reached it
      // would move the clock without moving the delay.
      await untilTimerPending();
      await advanceTime(1199, 100);
      atDelayMinusOne = pending.answered();
      await advanceTime(1, 1);
      await flushIo();
      atDelay = pending.answered();
      // Never leave the hook hanging when the answer is late: move the clock on until it comes, then let it finish.
      for (let step = 0; step < 100 && !pending.answered(); step += 1) {
        await advanceTime(100, 100);
        await flushIo();
      }
      await pending.done;
    } finally {
      jest.useRealTimers();
    }
  });

  afterAll(async () => {
    await mock.close();
  });

  it('has not answered CLOSING_ADVISOR/1/1 1 ms before its delay of 1,200 ms (F-11 AC-4)', () => {
    expect(atDelayMinusOne).toBe(false);
  });

  it('answers CLOSING_ADVISOR/1/1 once its delay of 1,200 ms has passed (F-11 AC-4)', () => {
    expect(atDelay).toBe(true);
  });
});
