import { describe, expect, it } from 'vitest';
import {
  browseFilterChips,
  browseReminderFilter,
  browseScrollKey,
  commitBrowseFilters,
  removeBrowseFilter,
  resetBrowseDraft,
  resetBrowseFilters,
} from './browse-filters';

describe('contextual browse filters', () => {
  it('resets only the exposed draft, including a search range, under one guard', () => {
    for (const scope of [undefined, null, 'fixed']) {
      for (const range of ['today', 'upcoming']) {
        const applied = {
          ...resetBrowseFilters('agenda', scope),
          ...(range === 'today' ? {} : { listId: 'work', overdueOnly: true }),
        };
        let draft = applied,
          rangeDraft = range;
        const reset = (blocked: boolean) =>
          resetBrowseDraft(
            'agenda',
            scope,
            blocked,
            (next) => {
              draft = next;
            },
            (next) => {
              rangeDraft = next;
            },
          );
        reset(true);
        expect(draft).toBe(applied);
        expect(rangeDraft).toBe(range);
        reset(false);
        expect(draft).toEqual(resetBrowseFilters('agenda', scope));
        expect(rangeDraft).toBe('agenda');
      }
    }
    let skipped = true;
    for (const selecting of [true, false]) {
      resetBrowseDraft('completed', undefined, selecting, (next) => {
        skipped = next.includeSkipped;
      });
      expect(skipped).toBe(selecting);
    }
  });
  it('keeps browse positions separate across views, scope and applied filters', () => {
    const unfiltered = resetBrowseFilters('agenda');
    const keys = [
      browseScrollKey('agenda', 'agenda', unfiltered),
      browseScrollKey('agenda', 'today', unfiltered),
      browseScrollKey('agenda', 'agenda', { ...unfiltered, overdueOnly: true }),
      browseScrollKey('agenda', 'agenda', { ...unfiltered, listId: null }),
      browseScrollKey('agenda', 'agenda', { ...unfiltered, listId: 'none' }),
      browseScrollKey('list:null', 'agenda', { ...unfiltered, listId: null }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('keeps a draft separate until one complete commit, and cancellation retains the original query', () => {
    const applied = resetBrowseFilters('agenda');
    const draft = { ...applied, listId: 'work', overdueOnly: true, deliveryIssuesOnly: true };
    expect(browseReminderFilter('agenda', applied, { view: 'today', search: 'bill' })).toEqual({
      view: 'today',
      search: 'bill',
      overdueOnly: false,
      deliveryIssuesOnly: false,
    });
    const committed = commitBrowseFilters('agenda', applied, draft)!;
    expect(browseReminderFilter('agenda', committed, { view: 'today', search: 'bill' })).toEqual({
      view: 'today',
      search: 'bill',
      listId: 'work',
      overdueOnly: true,
      deliveryIssuesOnly: true,
    });
    expect(applied).toEqual(resetBrowseFilters('agenda'));
    expect(commitBrowseFilters('agenda', applied, applied)).toBe(applied);
  });
  it('rejects filter edits during selection and pending or uncertain operations', () => {
    const applied = { ...resetBrowseFilters('completed'), includeSkipped: true };
    const draft = resetBrowseFilters('completed');
    for (const guard of [
      { selecting: true },
      { guarded: true },
      { selecting: true, guarded: true },
    ])
      expect(commitBrowseFilters('completed', applied, draft, guard)).toBeNull();
    expect(applied.includeSkipped).toBe(true);
  });
  it('distinguishes all lists, No list and a named list whose ID is none', () => {
    const context = { view: 'deleted' as const, search: '' };
    const all = resetBrowseFilters('deleted');
    expect(browseReminderFilter('deleted', all, context)).not.toHaveProperty('listId');
    expect(browseReminderFilter('deleted', { ...all, listId: null }, context).listId).toBeNull();
    expect(browseReminderFilter('deleted', { ...all, listId: 'none' }, context).listId).toBe(
      'none',
    );
  });
  it('never broadens fixed membership through drafts, chip removal or full reset', () => {
    for (const fixedListId of ['work', null]) {
      const applied = { ...resetBrowseFilters('completed', fixedListId), includeSkipped: true };
      const committed = commitBrowseFilters(
        'completed',
        applied,
        removeBrowseFilter(applied, 'listId'),
        { fixedListId },
      )!;
      expect(committed.listId).toBe(fixedListId);
      expect(browseFilterChips('completed', committed, [], fixedListId)).toEqual([
        { field: 'includeSkipped', label: 'Skipped included' },
      ]);
      const reset = resetBrowseFilters('completed', fixedListId);
      expect(
        browseReminderFilter('completed', reset, {
          view: 'completed',
          search: 'bill',
          fixedListId,
        }),
      ).toEqual({ view: 'completed', search: 'bill', listId: fixedListId, includeSkipped: false });
    }
  });
  it('removes one chip without changing other filters; full reset includes skipped but preserves query context', () => {
    const applied = { ...resetBrowseFilters('completed'), listId: null, includeSkipped: true };
    expect(removeBrowseFilter(applied, 'listId')).toEqual({ ...applied, listId: undefined });
    expect(removeBrowseFilter(applied, 'includeSkipped')).toEqual({
      ...applied,
      includeSkipped: false,
    });
    expect(browseFilterChips('completed', applied)).toHaveLength(2);
    expect(
      browseReminderFilter('completed', resetBrowseFilters('completed'), {
        view: 'completed',
        search: 'bill',
      }),
    ).toEqual({ view: 'completed', search: 'bill', includeSkipped: false });
  });
  it('omits irrelevant filter fields without changing the native query meaning', () => {
    const mixed = {
      listId: 'work',
      overdueOnly: true,
      deliveryIssuesOnly: true,
      includeSkipped: true,
    };
    expect(browseReminderFilter('deleted', mixed, { view: 'deleted', search: '' })).toEqual({
      view: 'deleted',
      search: '',
      listId: 'work',
    });
    expect(
      browseFilterChips('agenda', mixed, [
        { id: 'work', name: 'Work', revision: 1, overdueCount: 0 },
      ]),
    ).toEqual([
      { field: 'listId', label: 'List: Work' },
      { field: 'overdueOnly', label: 'Overdue' },
      { field: 'deliveryIssuesOnly', label: 'Alert problems' },
    ]);
  });
});
