import type { Occurrence, ReminderPage } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import type { Translator } from '../localization';

export function agendaNextProjection(
  pages: readonly Pick<ReminderPage, 'earliestScheduledAlertMs'>[] = [],
) {
  const target = pages[0]?.earliestScheduledAlertMs ?? null;
  const consistent = pages.every((page) => (page.earliestScheduledAlertMs ?? null) === target);
  return { target: consistent ? target : null, consistent };
}

/** An older cached page may still contain the reminder immediately after Done. */
export function completionSuperseded(
  receipt: Pick<Occurrence, 'id' | 'revision'>,
  pages: readonly { items: readonly Pick<Occurrence, 'id' | 'completed' | 'revision'>[] }[] = [],
) {
  return pages.some((page) =>
    page.items.some(
      (item) => item.id === receipt.id && item.revision > receipt.revision && !item.completed,
    ),
  );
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

/** Only repeated titles need an ordinal. Positions follow rendered order, never record IDs. */
export function duplicateTitlePositions(items: readonly Pick<Occurrence, 'id' | 'title'>[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { title } of items) {
    if (seen.has(title)) repeated.add(title);
    seen.add(title);
  }
  const positions = new Map<string, number>();
  items.forEach(({ id, title }, index) => {
    if (repeated.has(title)) positions.set(id, index + 1);
  });
  return positions;
}

export function spokenReminderTitle(
  item: Pick<Occurrence, 'id' | 'title'>,
  positions: ReadonlyMap<string, number>,
  t: Translator,
) {
  const position = positions.get(item.id);
  return position === undefined
    ? item.title
    : t('repeated_reminder_title', { title: item.title, position });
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
