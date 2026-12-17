import { describe, expect, it } from 'vitest';
import {
  agendaNextProjection,
  agendaSections,
  groupAgendaPages,
  loadedRecords,
} from './browse-projection';

describe('loaded collection projection', () => {
  it.each([0, 1, 16, 50, 51, 151, 1_001])(
    'preserves every loaded identity at %i records',
    (size) => {
      const items = Array.from({ length: size }, (_, index) => ({ id: String(index) }));
      const pages = Array.from({ length: Math.ceil(size / 50) }, (_, index) => ({
        items: items.slice(index * 50, (index + 1) * 50),
      }));
      expect(loadedRecords(pages)).toEqual(items);
    },
  );

  it('keeps the first position and the latest payload when cursor pages overlap', () => {
    const first = { id: 'a', revision: 1 };
    const family = { id: 'routine:family', revision: 1 };
    const updated = { ...first, revision: 2 };
    const last = { id: 'b', revision: 1 };
    expect(loadedRecords([{ items: [first, family] }, { items: [updated, last] }])).toEqual([
      updated,
      family,
      last,
    ]);
  });
});

describe('Agenda pages and sections', () => {
  it('does not promote a result when the global target is absent or pages disagree', () => {
    const snapshot = (earliestScheduledAlertMs: number | null) => ({ earliestScheduledAlertMs });
    expect(agendaNextProjection([snapshot(1), snapshot(1)])).toEqual({
      target: 1,
      consistent: true,
    });
    expect(agendaNextProjection([snapshot(1), snapshot(2)])).toEqual({
      target: null,
      consistent: false,
    });
    expect(agendaNextProjection([snapshot(null)])).toEqual({ target: null, consistent: true });
  });
  const overdue = { id: 'a', agendaGroup: 'overdue' };
  const today = { id: 'b', agendaGroup: '2026-12-16' };
  const sameDay = { id: 'c', agendaGroup: today.agendaGroup };
  const later = { id: 'd', agendaGroup: '2026-12-19' };

  it('keeps first group appearance and native item order across cursor pages', () => {
    const { loaded, groups } = groupAgendaPages([
      { items: [overdue, today] },
      { items: [sameDay, later] },
    ]);
    expect(loaded).toBe(4);
    expect([...groups]).toEqual([
      ['overdue', [overdue]],
      [today.agendaGroup, [today, sameDay]],
      [later.agendaGroup, [later]],
    ]);
  });

  it('keeps native totals for collapsed and partly loaded groups', () => {
    const { groups } = groupAgendaPages([{ items: [overdue, today, sameDay] }]);
    expect(agendaSections(groups, { overdue: 50, [today.agendaGroup]: 51 }, ['overdue'])).toEqual([
      { key: 'overdue', count: 50, expanded: false, data: [] },
      { key: today.agendaGroup, count: 51, expanded: true, data: [today, sameDay] },
    ]);
    expect(agendaSections(groups, undefined, [])[0].data).toEqual([overdue]);
  });
});
