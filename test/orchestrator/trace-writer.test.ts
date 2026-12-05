import cds from '@sap/cds';
import { findAgentEvent, writeTraceEvent } from '../../srv/orchestrator/trace-writer';
import { NOW, createRun, isoTime, traceEvents } from '../helpers/close-run';
import { ROOT } from '../helpers/model';
import type { Row } from '../helpers/seed';

const test = cds.test(ROOT);

describe('writeTraceEvent and findAgentEvent (INT-08)', () => {
  let runId: string;
  let otherRunId: string;
  let firstEvent: Row | undefined;

  beforeAll(async () => {
    await test.data.reset();
    runId = await createRun();
    otherRunId = await createRun();
    await writeTraceEvent({
      runId,
      occurredAt: NOW,
      actor: 'AGENT_ACCR_01',
      actorType: 'AGENT',
      actionName: 'POSTED',
      text: { key: 'reason.overLimit', args: ['25,000.01', '25,000.00'] },
      reference: '0100000001',
      sourceReference: '4500001001',
    });
    firstEvent = (await traceEvents(runId))[0];
  });

  it('inserts exactly one row for one event (F-04 AC-33)', async () => {
    expect(await traceEvents(runId)).toHaveLength(1);
  });

  it('stores time, actor, actor type, action name, reference and source reference as given (F-04 AC-32)', () => {
    expect({
      occurredAt: isoTime(firstEvent?.occurredAt),
      actor: firstEvent?.actor,
      actorType: firstEvent?.actorType,
      actionName: firstEvent?.actionName,
      reference: firstEvent?.reference,
      sourceReference: firstEvent?.sourceReference,
    }).toEqual({
      occurredAt: isoTime(NOW),
      actor: 'AGENT_ACCR_01',
      actorType: 'AGENT',
      actionName: 'POSTED',
      reference: '0100000001',
      sourceReference: '4500001001',
    });
  });

  it('stores a rendered text, not the text key (F-04 AC-32)', () => {
    const text = String(firstEvent?.text ?? '');
    expect(text.trim()).not.toBe('');
    expect(text).not.toBe('reason.overLimit');
    expect(text).toContain('25,000.01');
  });

  it('leaves an earlier event unchanged when a second event is written (F-04 AC-33)', async () => {
    await writeTraceEvent({
      runId,
      occurredAt: NOW,
      actor: 'controller',
      actorType: 'HUMAN',
      actionName: 'APPROVED',
      text: { key: 'reason.overLimit', args: ['48,200.00', '25,000.00'] },
    });
    const events = await traceEvents(runId);
    expect(events).toHaveLength(2);
    expect(events.find((event) => event.ID === firstEvent?.ID)).toEqual(firstEvent);
  });

  it('finds the stored document number of a POSTED event by run, actor and source reference (F-04 AC-17, R6)', async () => {
    await expect(findAgentEvent({ runId, actor: 'AGENT_ACCR_01', actionName: 'POSTED', sourceReference: '4500001001' })).resolves.toBe(
      '0100000001',
    );
  });

  it.each([
    ['another run', { actor: 'AGENT_ACCR_01', actionName: 'POSTED', sourceReference: '4500001001' }, 'other'],
    ['another actor', { actor: 'AGENT_ICO_01', actionName: 'POSTED', sourceReference: '4500001001' }, 'same'],
    ['another action', { actor: 'AGENT_ACCR_01', actionName: 'CLEARED', sourceReference: '4500001001' }, 'same'],
    ['another source reference', { actor: 'AGENT_ACCR_01', actionName: 'POSTED', sourceReference: '4500001002' }, 'same'],
  ] as const)('finds nothing for %s (F-04 AC-17, R6)', async (_label, query, run) => {
    await expect(findAgentEvent({ runId: run === 'same' ? runId : otherRunId, ...query })).resolves.toBeUndefined();
  });
});
