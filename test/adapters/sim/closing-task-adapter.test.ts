import cds from '@sap/cds';
import { bindPorts } from '../../../srv/adapters/index';
import type { ClosingTask } from '../../../srv/ports/closing-task.port';
import { ROOT } from '../../helpers/model';
import type { Row } from '../../helpers/seed';
import { simSnapshot } from '../../helpers/sim-snapshot';

cds.test(ROOT);

const PERIOD = '10/2026';

describe('SimClosingTaskAdapter (ClosingTaskPort, simulated)', () => {
  let before: Record<string, Row[]>;
  let tasks: ClosingTask[];

  beforeAll(async () => {
    before = await simSnapshot();
    tasks = await bindPorts('SIMULATED').closingTasks.listClosingTasks('1010', PERIOD);
  });

  /** The task with the given sequence number, failing clearly when it is missing. */
  function taskAt(seqNo: number): ClosingTask {
    const task = tasks.find((candidate) => candidate.seqNo === seqNo);
    if (!task) {
      throw new Error(`No task with sequence ${seqNo}`);
    }
    return task;
  }

  it('lists 42 closing tasks for 1010 in 10/2026 (F-03 AC-7)', () => {
    expect(tasks).toHaveLength(42);
  });

  it('numbers the tasks 1 to 42, each sequence once (F-03 AC-7)', () => {
    const sequence = tasks.map((task) => task.seqNo).sort((a, b) => a - b);
    expect(sequence).toEqual(Array.from({ length: 42 }, (_, i) => i + 1));
  });

  it('flags exactly 5 tasks as open (F-03 AC-7)', () => {
    expect(tasks.filter((task) => task.isOpen === true)).toHaveLength(5);
  });

  it('gives every task an owner and an owner team (F-03 AC-7)', () => {
    const missing = tasks.filter((task) => !task.owner?.trim() || !task.ownerTeam?.trim());
    expect(missing).toEqual([]);
  });

  it('returns "Confirm inventory valuation" as open task 39 of Inventory Accounting (F-03 AC-7)', () => {
    const task = taskAt(39);
    expect({ title: task.title, ownerTeam: task.ownerTeam, isOpen: task.isOpen }).toEqual({
      title: 'Confirm inventory valuation',
      ownerTeam: 'Inventory Accounting',
      isOpen: true,
    });
  });

  it('names open task 38 "Post goods-in-transit adjustments" of Logistics Accounting as predecessor of task 39 (F-03 AC-7)', () => {
    const predecessor = taskAt(38);
    expect(taskAt(39).predecessorId).toBe(predecessor.id);
    expect({ title: predecessor.title, ownerTeam: predecessor.ownerTeam, isOpen: predecessor.isOpen }).toEqual({
      title: 'Post goods-in-transit adjustments',
      ownerTeam: 'Logistics Accounting',
      isOpen: true,
    });
  });

  it('returns an empty list for company code 1710 (F-03 AC-8)', async () => {
    await expect(bindPorts('SIMULATED').closingTasks.listClosingTasks('1710', PERIOD)).resolves.toEqual([]);
  });

  it('returns an empty list for period 11/2026 (F-03 AC-8)', async () => {
    await expect(bindPorts('SIMULATED').closingTasks.listClosingTasks('1010', '11/2026')).resolves.toEqual([]);
  });

  it('changes no row of the sim tables while reading (F-03 AC-16)', async () => {
    expect(await simSnapshot()).toEqual(before);
  });
});
