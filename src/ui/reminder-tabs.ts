import { infiniteQueryOptions, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { ReminderFilter } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  browseReminderFilter,
  resetBrowseFilters,
  type BrowseKind,
} from '../domain/browse-filters';
import { collectionKey, readRootSnapshot, rootKey } from '../domain/navigation';
import { engine, nativeAvailable } from './native';

/** Match the destination's retained filters, list scope and search before it mounts. */
export function retainedReminderFilter(kind: BrowseKind, fixedListId?: string | null) {
  const key =
    kind === 'agenda'
      ? rootKey(fixedListId === undefined ? { kind } : { kind: 'list', listId: fixedListId })
      : collectionKey(kind, fixedListId);
  const filters = readRootSnapshot(key + ':filters', resetBrowseFilters(kind, fixedListId));
  return browseReminderFilter(kind, filters, {
    view:
      kind === 'agenda' ? readRootSnapshot<ReminderFilter['view']>(key + ':view', 'agenda') : kind,
    fixedListId,
    search: readRootSnapshot(key + ':search', ''),
  });
}

/** Touch preparation and visible results share one cache entry and one native read. */
export function reminderPages(filter: ReminderFilter) {
  return infiniteQueryOptions({
    queryKey: ['reminders', filter] as const,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => engine().queryReminders(filter, pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function useReminderTabs<T extends string>({
  value,
  active,
  prepareWhenReady,
  filterFor,
  select,
}: {
  value: T;
  active: boolean;
  /** Other choices on this screen, supplied only once the visible page has loaded. */
  prepareWhenReady?: readonly T[];
  filterFor: (next: T) => ReminderFilter | undefined;
  select: (next: T) => void;
}) {
  const client = useQueryClient();
  // A quick tap can outrun the first native read. Prepare only missing first
  // pages, one at a time, after the visible results have had a frame to draw.
  useEffect(() => {
    if (!active || !nativeAvailable || !prepareWhenReady) return;
    const queue = prepareWhenReady
      .filter((choice) => choice !== value)
      .map(filterFor)
      .filter((filter) => filter != null)
      .map(reminderPages)
      .filter(({ queryKey }) => !client.getQueryState(queryKey));
    if (!queue.length) return;
    let cancelled = false;
    const prepare = async () => {
      for (const options of queue) {
        if (cancelled || (AppState.currentState && AppState.currentState !== 'active')) return;
        if (client.getQueryState(options.queryKey)) continue;
        await client.infiniteQuery(options).catch(() => undefined);
      }
    };
    const frame = requestAnimationFrame(() => void prepare());
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [active, client, filterFor, prepareWhenReady, value]);
  const pending = useRef<number | null>(null);
  const cancel = () => {
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = null;
  };
  useLayoutEffect(() => cancel, [active, value]);
  const onPrepare = (next: T) => {
    if (!active || !nativeAvailable || next === value) return;
    const filter = filterFor(next);
    if (!filter) return;
    const options = reminderPages(filter);
    // The visible query owns retry and error presentation.
    if (!client.getQueryData(options.queryKey))
      return client.infiniteQuery(options).catch(() => undefined);
  };
  const onChange = (next: T) => {
    cancel();
    if (!active || next === value) return;
    // A very short tap or keyboard activation can finish before touch preparation.
    // Give an uncached read at most one frame. A later tap or blur supersedes it.
    const read = onPrepare(next);
    if (!read) return select(next);
    const frame = requestAnimationFrame(() => {
      pending.current = null;
      select(next);
    });
    pending.current = frame;
    void read.then(() => {
      if (pending.current !== frame) return;
      cancel();
      select(next);
    });
  };
  return { value, onPrepare, onChange };
}
