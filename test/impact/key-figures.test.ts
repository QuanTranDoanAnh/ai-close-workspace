import type { KeyFigureEvent, KeyFigures } from '../../srv/impact/key-figures';
import { countBlockers, nextKeyFigures } from '../../srv/impact/key-figures';

const ZERO: KeyFigures = { postingsAuto: 0, postingsApproved: 0, blockersNow: 0, changeCounter: 0 };

function apply(start: KeyFigures, events: KeyFigureEvent[], blockersNow = 0): KeyFigures {
  return events.reduce((figures, event) => nextKeyFigures(figures, event, blockersNow), start);
}

describe('nextKeyFigures', () => {
  it('counts nine automatic and two approved postings from zero: 11 postings and clearings, 9 without a human decision (F-04 AC-31, R13)', () => {
    const events: KeyFigureEvent[] = [...Array<KeyFigureEvent>(9).fill('AUTO_POSTED'), 'APPROVED_POSTED', 'APPROVED_POSTED'];
    const figures = apply(ZERO, events);
    expect(figures.postingsAuto).toBe(9);
    expect(figures.postingsApproved).toBe(2);
    expect(figures.postingsAuto + figures.postingsApproved).toBe(11);
  });

  it('counts seven automatic postings for the seven receipts at or below the limit (F-04 AC-16, R13)', () => {
    expect(apply(ZERO, Array<KeyFigureEvent>(7).fill('AUTO_POSTED')).postingsAuto).toBe(7);
  });

  it('takes one away from postingsApproved on REVERSED (F-04 AC-31, R13)', () => {
    const figures = apply(ZERO, ['APPROVED_POSTED', 'REVERSED']);
    expect(figures.postingsApproved).toBe(0);
    expect(figures.postingsAuto).toBe(0);
  });

  it('raises changeCounter by one on every event (F-04 AC-31, R13)', () => {
    const events: KeyFigureEvent[] = ['AUTO_POSTED', 'APPROVED_POSTED', 'REVERSED', 'STATE_CHANGED'];
    const counters = events.map((_, index) => apply(ZERO, events.slice(0, index + 1)).changeCounter);
    expect(counters).toEqual([1, 2, 3, 4]);
  });

  it('leaves the posting counters unchanged on STATE_CHANGED (F-04 AC-31, R13)', () => {
    const start: KeyFigures = { postingsAuto: 7, postingsApproved: 1, blockersNow: 6, changeCounter: 10 };
    const figures = nextKeyFigures(start, 'STATE_CHANGED', 6);
    expect(figures).toEqual({ postingsAuto: 7, postingsApproved: 1, blockersNow: 6, changeCounter: 11 });
  });

  it('sets blockersNow to the recounted value passed in (F-04 AC-31, R13)', () => {
    expect(nextKeyFigures(ZERO, 'APPROVED_POSTED', 5).blockersNow).toBe(5);
  });

  it('does not change the figures it is given (F-04 AC-4, R13)', () => {
    const start: KeyFigures = { postingsAuto: 3, postingsApproved: 1, blockersNow: 6, changeCounter: 4 };
    nextKeyFigures(start, 'AUTO_POSTED', 6);
    expect(start).toEqual({ postingsAuto: 3, postingsApproved: 1, blockersNow: 6, changeCounter: 4 });
  });

  it('gives identical results when the same event is applied twice to the same figures (F-04 AC-4, R13)', () => {
    expect(nextKeyFigures(ZERO, 'AUTO_POSTED', 6)).toStrictEqual(nextKeyFigures(ZERO, 'AUTO_POSTED', 6));
  });
});

describe('countBlockers', () => {
  it('sums pending proposals, open handoffs and open closing tasks (F-04 AC-16, R13)', () => {
    expect(countBlockers({ pendingProposals: 2, openHandoffs: 1, openClosingTasks: 3 })).toBe(6);
  });

  it('is zero when nothing is open (F-04 AC-16, R13)', () => {
    expect(countBlockers({ pendingProposals: 0, openHandoffs: 0, openClosingTasks: 0 })).toBe(0);
  });
});
