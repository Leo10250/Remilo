import type { Occurrence, ReminderPage } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

export function agendaNextProjection(
  pages: readonly Pick<ReminderPage, 'earliestScheduledAlertMs'>[] = [],
) {
  const target = pages[0]?.earliestScheduledAlertMs ?? null;
  const consistent = pages.every((page) => (page.earliestScheduledAlertMs ?? null) === target);
  return { target: consistent ? target : null, consistent };
}

export function loadedRecords<T extends Pick<Occurrence, 'id'>>(
  pages: readonly { items: readonly T[] }[] = [],
): T[] {
  const records = new Map<string, T>();
  for (const page of pages) {
    for (const item of page.items) records.set(item.id, item);
  }
  return [...records.values()];
}

export function groupAgendaPages<T extends Pick<Occurrence, 'agendaGroup'>>(
  pages: readonly { items: readonly T[] }[] = [],
) {
  let loaded = 0;
  const groups = new Map<string, T[]>();
  for (const page of pages) {
    loaded += page.items.length;
    for (const item of page.items) {
      const group = groups.get(item.agendaGroup);
      if (group) group.push(item);
      else groups.set(item.agendaGroup, [item]);
    }
  }
  return { loaded, groups };
}

export function agendaSections<T>(
  groups: ReadonlyMap<string, T[]>,
  nativeCounts: ReminderPage['groups'] | undefined,
  collapsed: readonly string[],
) {
  const hidden = new Set(collapsed);
  return Array.from(groups, ([key, items]) => ({
    key,
    count: nativeCounts?.[key] ?? items.length,
    data: hidden.has(key) ? [] : items,
    expanded: !hidden.has(key),
  }));
}
