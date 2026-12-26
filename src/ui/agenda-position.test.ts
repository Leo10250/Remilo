import { describe, expect, it } from 'vitest';
import { agendaAnchor, agendaPosition } from './agenda-position';

describe('Agenda position across browse scopes', () => {
  const anchor = { id: 'book', within: 8 };
  const rows = new Map([['book', { y: 492, height: 74 }]]);

  it('captures a row only when its content crosses the top of the viewport', () => {
    expect(agendaAnchor(500, rows)).toEqual(anchor);
    expect(agendaAnchor(492, rows)).toEqual({ id: 'book', within: 0 });
    expect(agendaAnchor(491, rows)).toBeNull();
    expect(agendaAnchor(566, rows)).toBeNull();
  });

  it('waits when the first virtualized batch reaches the reminder but cannot align it yet', () => {
    expect(agendaPosition(500, anchor, rows, 'last', 549, 582)).toEqual({ y: 33, settled: false });
    expect(agendaPosition(500, anchor, rows, 'last', 549, 2210)).toEqual({ y: 500, settled: true });
  });

  it('follows a retained reminder when neighbors change or the row becomes shorter', () => {
    const moved = new Map([['book', { y: 350, height: 70 }]]);
    expect(agendaPosition(500, anchor, moved, 'last', 500, 1900)).toEqual({
      y: 358,
      settled: true,
    });
    expect(agendaPosition(563, { ...anchor, within: 71 }, moved, 'last', 500, 1900).y).toBe(419);
  });

  it('waits for the target if it still exists and clamps at a new end when it was removed', () => {
    expect(agendaPosition(500, anchor, new Map(), 'last', 500, 1900)).toEqual({
      y: 500,
      settled: false,
    });
    expect(agendaPosition(600, null, rows, 'book', 500, 650)).toEqual({ y: 150, settled: true });
    expect(agendaPosition(600, null, new Map(), undefined, 500, 500)).toEqual({
      y: 0,
      settled: true,
    });
  });
});
