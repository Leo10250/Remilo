/** Synthetic, memory-only visual-review adapter. Never a scheduler or Android verification. */
import type {
  AppSettings,
  Command,
  CommandResult,
  ImportPreview,
  Occurrence,
  ReminderDraft,
  ReminderFilter,
  ReminderPage,
  ListRecord,
  PostponeTimeInput,
  RecurrenceDraft,
  RepeatFamily,
  ResolvedReminderDraft,
  SchedulePreview,
  SchedulePreviewInput,
  Series,
  SoundPreviewSnapshot,
  TimeConversion,
  TimeConversionInput,
  TimeZoneOption,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { civilAt, deviceZone } from '../../src/domain/time';
import { repeatLabel } from '../../src/domain/repeat';
import { resolveLanguage } from '../../src/localization';
import { nextAlertTime } from '../../src/domain/alert-eligibility';
import { routinePreview } from './preview-routines';

const review = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
let settings: AppSettings = {
  trashDays: 30,
  completedDays: 0,
  routineHistoryDays: 0,
  revision: 1,
  snoozeMinutes: 10,
  tomorrowMorning: 600,
  tomorrowAfternoon: 840,
  tomorrowEvening: 1020,
  sound: 'remilo',
  vibration: true,
  hideAlarmTitlesWhenLocked: false,
  theme: 'light',
  atmosphere: 'automatic',
  language: 'system',
};
if (review.get('reviewLanguage') === 'zh-Hans' || review.get('reviewLanguage') === 'en')
  settings.language = review.get('reviewLanguage') as 'en' | 'zh-Hans';
const reviewScene = review.get('reviewScene'),
  reviewBrightness = review.get('reviewBrightness');
let capabilityReads = 0;
let languageUnavailable = review.get('reviewStartup') === 'retry';
if (
  reviewScene === 'automatic' ||
  reviewScene === 'sunrise' ||
  reviewScene === 'sky' ||
  reviewScene === 'evening' ||
  reviewScene === 'night' ||
  reviewScene === 'plain'
)
  settings.atmosphere = reviewScene;
if (reviewBrightness === 'system' || reviewBrightness === 'light' || reviewBrightness === 'dark')
  settings.theme = reviewBrightness;
const today = new Date();
today.setHours(9, 0, 0, 0);
const dayMs = 86_400_000,
  clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const civilMs = (local: string) => Date.parse(local + 'Z');
const localAfterDays = (local: string, days: number) =>
  new Date(civilMs(local) + days * dayMs).toISOString().slice(0, 19);
let identity = 0;
const nextId = () => 'fixture-' + ++identity;
const lists = new Map<string, ListRecord>([
  ['personal', { id: 'personal', name: 'Personal', revision: 1, overdueCount: 0 }],
  ['work', { id: 'work', name: 'Work', revision: 1, overdueCount: 0 }],
  ['health', { id: 'health', name: 'Health', revision: 1, overdueCount: 0 }],
]);
if (review.get('reviewLists') === 'empty') lists.clear();
if (review.get('reviewLists') === 'single') {
  for (const id of lists.keys()) if (id !== 'personal') lists.delete(id);
}
const make = (
  id: string,
  title: string,
  offset: number,
  changes: Partial<Occurrence> = {},
): Occurrence => {
  const event = today.getTime() + offset;
  return {
    id,
    title,
    eventStartMs: event,
    eventEndMs: event + 1_800_000,
    dueAtMs: event,
    alarmAtMs: event,
    nextAlertMs: event,
    mode: 'Alarm',
    completed: false,
    deleted: false,
    skipped: false,
    revision: 1,
    generation: 1,
    deliveryState: 'Scheduled',
    notes: '',
    listName: '',
    listId: null,
    allDay: false,
    zoneId: 'America/Los_Angeles',
    dueLinked: true,
    alarmLinked: true,
    sound: 'remilo',
    vibration: true,
    segmentId: null,
    nominalSlot: null,
    exception: false,
    seriesState: null,
    repeatSummary: null,
    overdue: false,
    overdueAtMs: event,
    quickSnoozeMinutes: settings.snoozeMinutes,
    agendaGroup: '',
    agendaAtMs: event,
    history: [{ kind: 'Create', atMs: event - dayMs, targetMs: event }],
    ...changes,
  };
};
const items: Occurrence[] = [
  make('parcel', 'Pick up the parcel', -dayMs, {
    deliveryState: 'Stopped',
    nextAlertMs: null,
    listName: 'Personal',
    listId: 'personal',
  }),
  make('dentist', 'Book the dentist', -2 * dayMs, {
    nextAlertMs: today.getTime() + dayMs,
    alertAdjustment: 'Postponed',
  }),
  make('review', 'Review the proposal', 5 * 3_600_000, {
    listName: 'Work',
    listId: 'work',
    notes: 'Review the summary and send your comments.',
  }),
  make('walk', 'Evening walk', 9 * 3_600_000, {
    segmentId: 'daily',
    repeatSummary: 'Every day',
    seriesState: 'Active',
  }),
  make('groceries', 'Groceries for the weekend', dayMs + 3 * 3_600_000),
  make(
    'long',
    'Prepare the complete presentation and supporting notes for the upcoming project review',
    2 * dayMs,
    { listName: 'Work', listId: 'work' },
  ),
  make('done', 'Pay the electricity bill', -dayMs, {
    completed: true,
    deliveryState: 'Completed',
    nextAlertMs: null,
    history: [{ kind: 'Done', atMs: today.getTime() - 3_600_000, targetMs: null }],
  }),
  make('skip', 'A skipped daily walk', -dayMs, {
    skipped: true,
    deliveryState: 'Skipped',
    nextAlertMs: null,
    segmentId: 'daily',
    nominalSlot: civilAt(today.getTime() - dayMs, 'America/Los_Angeles'),
    history: [{ kind: 'Skip', atMs: today.getTime() - 7_200_000, targetMs: null }],
  }),
  make('trash', 'An old reminder', -dayMs, {
    deleted: true,
    deliveryState: 'Deleted',
    nextAlertMs: null,
    history: [{ kind: 'Delete', atMs: today.getTime() - 1_800_000, targetMs: null }],
  }),
  make('paused', 'Stretch and take a break', dayMs, {
    segmentId: 'paused-series',
    seriesState: 'Paused',
    deliveryState: 'Paused',
    nextAlertMs: null,
    repeatSummary: 'Every day',
  }),
];
const trashCount = review.get('reviewTrashCount');
const historyCount = trashCount ?? review.get('reviewHistoryCount');
if (review.get('reviewDenseBrowse') === '1') {
  for (let index = 1; index <= 150; index++) {
    const position = String(index).padStart(3, '0');
    const common = { mode: 'None', nextAlertMs: null } as const;
    items.push(
      make('dense-agenda-' + position, 'Synthetic Agenda ' + position, index * 300_000, {
        ...common,
        listId: index % 2 ? 'work' : 'personal',
        listName: index % 2 ? 'Work' : 'Personal',
        deliveryState: 'NoAlert',
      }),
      make('dense-history-' + position, 'Synthetic History ' + position, -dayMs - index * 60_000, {
        ...common,
        completed: true,
        deliveryState: 'Completed',
        history: [{ kind: 'Done', atMs: today.getTime() - index * 1000, targetMs: null }],
      }),
    );
  }
}
if (historyCount !== null) {
  const base = today.getTime() - dayMs;
  for (const item of items) {
    if (trashCount != null) item.deleted = false;
    else if (item.completed) item.completed = false;
  }
  for (let index = 1; index <= Math.min(151, Math.max(0, Number(historyCount))); index++) {
    const id = String(index).padStart(3, '0');
    items.push(
      make('history-' + id, index % 2 === 0 ? 'Receipt duplicate' : 'Receipt ' + id, -dayMs, {
        completed: trashCount == null,
        deleted: trashCount != null,
        allDay: index === 6,
        mode: 'None',
        nextAlertMs: null,
        deliveryState: trashCount != null ? 'Deleted' : 'Completed',
        history:
          index === 1
            ? []
            : [
                {
                  kind: trashCount != null ? 'Delete' : 'Done',
                  atMs: base - index * 1000,
                  targetMs: null,
                },
              ],
      }),
    );
  }
  lists.set('empty', { id: 'empty', name: 'Empty list', revision: 1, overdueCount: 0 });
  lists.set('none', {
    id: 'none',
    name: 'List with a sentinel-like ID',
    revision: 1,
    overdueCount: 0,
  });
}
const localReminderState = review.get('reviewReminderState');
if (localReminderState) {
  const item = items.find((item) => item.id === 'review')!;
  if (localReminderState === 'deadline')
    item.details = { deadlineMs: item.alarmAtMs - 30 * 60_000 };
  if (localReminderState === 'zone') item.zoneId = 'Asia/Shanghai';
  if (localReminderState === 'notification') {
    item.mode = 'Notification';
    item.deliveryState = 'Notified';
  }
  if (localReminderState === 'plain' || localReminderState === 'note') {
    item.details = {};
    item.notes = localReminderState === 'plain' ? '' : 'Bring the X-rays.';
  }
  if (localReminderState === 'dentist' || localReminderState === 'dentist-later') {
    const at = new Date(today).setHours(13, 30, 0, 0);
    const later = localReminderState === 'dentist-later';
    Object.assign(item, {
      title: 'Dentist appointment',
      notes: 'Bring the X-rays.',
      alarmAtMs: at,
      eventStartMs: at,
      eventEndMs: at + 1800000,
      dueAtMs: at,
      details: {
        startMs: at + (later ? 9000000 : 1800000),
        endMs: at + (later ? 12600000 : 5400000),
      },
      nextAlertMs: later ? at + 6300000 : at,
      agendaAtMs: later ? at + 6300000 : at,
      alertAdjustment: later ? 'Postponed' : undefined,
    });
  }
  if (localReminderState === 'none') {
    item.mode = 'None';
    item.deliveryState = 'NoAlert';
    item.nextAlertMs = null;
  }
  if (localReminderState === 'completed') {
    item.completed = true;
    item.deliveryState = 'Completed';
    item.nextAlertMs = null;
  }
  if (localReminderState === 'trash') {
    item.deleted = true;
    item.deliveryState = 'Deleted';
    item.nextAlertMs = null;
  }
  if (localReminderState === 'skipped') {
    item.skipped = true;
    item.deliveryState = 'Skipped';
    item.nextAlertMs = null;
  }
  if (localReminderState === 'blocked') item.deliveryState = 'Blocked';
  if (localReminderState === 'pending') item.deliveryState = 'Pending';
  if (localReminderState === 'ringing') item.deliveryState = 'Alerting';
  if (localReminderState === 'postponed') {
    item.nextAlertMs = today.getTime() + dayMs;
    item.agendaAtMs = item.nextAlertMs;
    item.alertAdjustment = 'Postponed';
  }
  if (localReminderState === 'snoozed') {
    item.nextAlertMs = Date.now() + 600_000;
    item.agendaAtMs = item.nextAlertMs;
    item.alertAdjustment = 'Snoozed';
  }
}
if (review.get('reviewText') === 'long')
  items.find((item) => item.id === 'review')!.title =
    'Review the complete project proposal and all supporting materials / 审阅完整项目计划及全部支持材料';
if (review.get('reviewCards') === 'states') {
  const now = Date.now(),
    zone = 'America/Los_Angeles',
    localStart = civilAt(now, zone).slice(0, 10) + 'T00:00:00';
  const allDayStart = convert({ zoneId: zone, local: localStart }).instantMs;
  const allDayEnd = convert({ zoneId: zone, local: localAfterDays(localStart, 1) }).instantMs;
  items.push(
    make('timed-out', 'An unanswered alarm', 0, {
      alarmAtMs: now - 180_000,
      nextAlertMs: null,
      deliveryState: 'TimedOut',
    }),
    make('notified', 'A delivered notification', 0, {
      mode: 'Notification',
      alarmAtMs: now - 3_600_000,
      nextAlertMs: null,
      deliveryState: 'Notified',
    }),
    make('no-alert-past', 'A saved reminder without an alert', 0, {
      mode: 'None',
      eventStartMs: now - 600_000,
      eventEndMs: now + 1_800_000,
      dueAtMs: now + dayMs,
      nextAlertMs: null,
      deliveryState: 'NoAlert',
      dueLinked: false,
    }),
    make('no-alert-future', 'Future work with an earlier independent Due', 0, {
      mode: 'None',
      eventStartMs: now + dayMs,
      eventEndMs: now + dayMs + 1_800_000,
      dueAtMs: now - 600_000,
      nextAlertMs: null,
      deliveryState: 'NoAlert',
      dueLinked: false,
    }),
    make('no-alert-all-day', 'An all-day reminder without an alert', 0, {
      mode: 'None',
      allDay: true,
      zoneId: zone,
      eventStartMs: allDayStart,
      eventEndMs: allDayEnd,
      dueAtMs: allDayEnd,
      nextAlertMs: null,
      deliveryState: 'NoAlert',
    }),
    make('blocked-alert', 'An alert blocked by permissions', 0, {
      alarmAtMs: now + 600_000,
      nextAlertMs: now + 600_000,
      deliveryState: 'Blocked',
    }),
    make('failed-alert', 'A notification delivery problem', 0, {
      mode: 'Notification',
      alarmAtMs: now - 180_000,
      nextAlertMs: null,
      deliveryState: 'Failed',
    }),
    make('done-repeat', 'A completed repeating reminder', -dayMs, {
      completed: true,
      deliveryState: 'Completed',
      nextAlertMs: null,
      listId: 'work',
      segmentId: 'daily',
      repeatSummary: 'Every day',
      exception: true,
      dueLinked: false,
      dueAtMs: now - 3_600_000,
    }),
    make('trash-completed', 'Completed work kept in Trash', -dayMs, {
      deleted: true,
      completed: true,
      deliveryState: 'Deleted',
      nextAlertMs: null,
    }),
    make('trash-skipped', 'A skipped occurrence kept in Trash', -dayMs, {
      deleted: true,
      skipped: true,
      deliveryState: 'Deleted',
      nextAlertMs: null,
    }),
  );
}
if (review.get('reviewSession') === 'ringing') {
  const now = Date.now();
  items.push(
    make('ring-one', 'First ringing reminder', 0, {
      alarmAtMs: now - 180_000,
      nextAlertMs: now - 180_000,
      deliveryState: 'Alerting',
    }),
    make('ring-two', 'Second ringing reminder', 0, {
      alarmAtMs: now - 180_000,
      nextAlertMs: now - 180_000,
      deliveryState: 'Alerting',
    }),
  );
}
if (review.get('reviewText') === 'long') {
  lists.forEach((list) => {
    list.name += ' · Shared household and work review / 家庭与工作共同安排';
  });
  items.forEach((item) => {
    item.title +=
      ' · Check every detail and coordinate the next steps / 检查全部细节并确认下一步安排';
    item.notes =
      'Review the complete proposal, confirm the arrangements with everyone involved, and keep the original Event, Due and Next alert separately visible.\n请仔细阅读完整说明，确认参与者的安排，并保留原始事件、截止时间和下一次提醒。长文本应自然换行，编辑时光标与操作按钮都必须保持可见。\n\n'.repeat(
        4,
      );
    item.listName = item.listId ? (lists.get(item.listId)?.name ?? '') : '';
  });
}
const listeners = new Set<() => void>(),
  receipts = new Map<string, CommandResult>();
const shortcutListeners = new Set<() => void>();
let shortcutPending = review.get('reviewQuickAdd') === '1';
function quickAdd() {
  shortcutPending = true;
  shortcutListeners.forEach((listener) => listener());
}
const routines = routinePreview(
  review.get('reviewRoutine') === '1',
  () => listeners.forEach((fn) => fn()),
  {
    progress: review.get('reviewRoutineProgress') === '1',
    illustration: review.get('reviewExerciseArt') === 'front-plank',
    shape: review.get('reviewRoutineShape') ?? undefined,
    history: review.get('reviewRoutineHistory') === '1',
  },
);
if (routines.progress)
  items.push(
    make(routines.progress.occurrenceId!, 'Weekly workout', 0, {
      mode: 'Notification',
      vibration: false,
      routine: routines.progress,
      overdue: false,
      overdueAtMs: null,
    }),
  );
const lostReplies = new Set<string>();
const retiredOccurrences = new Set<string>();
let historyAppendFailures = 0;
let editorRemoteChange = false;
const soundListeners = new Set<(snapshot: SoundPreviewSnapshot) => void>();
let soundPreview: SoundPreviewSnapshot | null = null;
const soundChanged = () => {
  if (soundPreview) soundListeners.forEach((fn) => fn(clone(soundPreview!)));
};
function overdueReference(item: Occurrence) {
  if (item.mode !== 'None') return item.nextAlertMs ?? item.alarmAtMs;
  if (!item.allDay) return item.eventStartMs;
  const zone = item.zoneId || deviceZone(),
    localStart = civilAt(item.eventStartMs, zone).slice(0, 10) + 'T00:00:00';
  return convert({ zoneId: zone, local: localAfterDays(localStart, 1) }).instantMs;
}
const queryLists = () => {
  const now = Date.now();
  return [...lists.values()]
    .map((list) => ({
      ...list,
      overdueCount: items.filter(
        (item) =>
          item.listId === list.id &&
          !item.completed &&
          !item.deleted &&
          !item.skipped &&
          item.deliveryState !== 'Paused' &&
          overdueReference(item) < now,
      ).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
};
const changed = () => {
  listeners.forEach((fn) => fn());
  timeListeners.forEach((fn) => fn(timePreferences()));
};
const timeListeners = new Set<
  (value: import('../../modules/remilo-alarm/src/RemiloAlarm.types').TimeDisplayPreferences) => void
>();
const timePreferences =
  (): import('../../modules/remilo-alarm/src/RemiloAlarm.types').TimeDisplayPreferences => {
    const resolvedLanguage =
      settings.language === 'system'
        ? resolveLanguage((review.get('reviewSystemLanguages') ?? 'en-US').split(','))
        : settings.language;
    return {
      uses24HourClock: review.get('reviewClock') === '24',
      localeTag:
        review.get('reviewLocale') ?? (resolvedLanguage === 'zh-Hans' ? 'zh-Hans' : 'en-US'),
      languagePreference: settings.language,
      resolvedLanguage,
    };
  };

/** Intl approximates native civil conversion solely to make the web form interactive. */
function convert(input: TimeConversionInput): TimeConversion {
  const { zoneId } = input;
  const offsetAt = (instant: number) =>
    (civilMs(civilAt(instant, zoneId)) - Math.floor(instant / 1_000) * 1_000) / 1_000;
  if (input.instantMs != null)
    return {
      zoneId,
      instantMs: input.instantMs,
      local: civilAt(input.instantMs, zoneId),
      offsetSeconds: offsetAt(input.instantMs),
      adjustment: 'none',
    };
  const nominal = civilMs(input.local);
  if (!Number.isFinite(nominal) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(input.local))
    throw new Error('Choose a valid local time.');
  const offsets = [...new Set([-2, -1, 0, 1, 2].map((days) => offsetAt(nominal + days * dayMs)))];
  const candidates = offsets.map((offset) => nominal - offset * 1_000).sort((a, b) => a - b);
  const matching = candidates.filter((instant) => civilMs(civilAt(instant, zoneId)) === nominal);
  const instantMs =
    matching[0] ??
    candidates
      .filter((instant) => civilMs(civilAt(instant, zoneId)) > nominal)
      .sort((a, b) => civilMs(civilAt(a, zoneId)) - civilMs(civilAt(b, zoneId)))[0];
  if (instantMs == null) throw new Error('This preview could not resolve the local time.');
  return {
    zoneId,
    instantMs,
    local: civilAt(instantMs, zoneId),
    offsetSeconds: offsetAt(instantMs),
    adjustment: matching.length > 1 ? 'earlierFold' : matching.length ? 'none' : 'gapForward',
  };
}
function resolvePostponeTime(input: PostponeTimeInput): TimeConversion {
  if (!Number.isSafeInteger(input.referenceAtMs)) throw new Error('Choose a future time.');
  let result: TimeConversion;
  if (input.kind === 'Relative') {
    if (![15, 30, 60, 1440].includes(input.minutes))
      throw new Error('Choose a supported postponement.');
    result = convert({
      zoneId: input.zoneId,
      instantMs: input.referenceAtMs + input.minutes * 60_000,
    });
  } else if (input.kind === 'Tomorrow') {
    if (
      !Number.isInteger(input.minutesOfDay) ||
      input.minutesOfDay < 0 ||
      input.minutesOfDay > 1439
    )
      throw new Error('Choose a valid clock time.');
    const date = localAfterDays(
      civilAt(input.referenceAtMs, input.zoneId).slice(0, 10) + 'T00:00:00',
      1,
    ).slice(0, 10);
    const clock =
      String(Math.floor(input.minutesOfDay / 60)).padStart(2, '0') +
      ':' +
      String(input.minutesOfDay % 60).padStart(2, '0');
    result = convert({ zoneId: input.zoneId, local: date + 'T' + clock + ':00' });
  } else result = convert({ zoneId: input.zoneId, local: input.local });
  if (result.instantMs <= input.referenceAtMs) throw new Error('Choose a future time.');
  return result;
}
const zoneSeeds = [
  ['America/Los_Angeles', 'Los Angeles', 'United States'],
  ['US/Pacific', 'Los Angeles', 'United States'],
  ['America/New_York', 'New York', 'United States'],
  ['America/Chicago', 'Chicago', 'United States'],
  ['America/Denver', 'Denver', 'United States'],
  ['America/Toronto', 'Toronto', 'Canada'],
  ['America/Mexico_City', 'Mexico City', 'Mexico'],
  ['America/Sao_Paulo', 'São Paulo', 'Brazil'],
  ['Europe/London', 'London', 'United Kingdom'],
  ['Europe/Paris', 'Paris', 'France'],
  ['Europe/Berlin', 'Berlin', 'Germany'],
  ['Europe/Rome', 'Rome', 'Italy'],
  ['Europe/Helsinki', 'Helsinki', 'Finland'],
  ['Asia/Tokyo', 'Tokyo', 'Japan'],
  ['Asia/Seoul', 'Seoul', 'South Korea'],
  ['Asia/Shanghai', 'Shanghai', 'China'],
  ['Asia/Kolkata', 'Kolkata', 'India'],
  ['Asia/Dubai', 'Dubai', 'United Arab Emirates'],
  ['Asia/Singapore', 'Singapore', 'Singapore'],
  ['Australia/Sydney', 'Sydney', 'Australia'],
  ['Pacific/Auckland', 'Auckland', 'New Zealand'],
  ['Africa/Johannesburg', 'Johannesburg', 'South Africa'],
  ['UTC', 'UTC', 'Worldwide'],
  ['Etc/UTC', 'UTC', 'Worldwide'],
];
function zones(atMs: number): TimeZoneOption[] {
  const seeds = zoneSeeds.some(([id]) => id === deviceZone())
    ? zoneSeeds
    : [
        ...zoneSeeds,
        [deviceZone(), deviceZone().split('/').at(-1)!.replaceAll('_', ' '), 'Device time zone'],
      ];
  return seeds
    .map(([id, label, region]) => ({
      id,
      label,
      region,
      offsetSeconds: convert({ zoneId: id, instantMs: atMs }).offsetSeconds,
    }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}
function draft(input: Partial<ReminderDraft>, old?: Occurrence): ResolvedReminderDraft {
  const event = input.eventStartMs ?? input.alarmAtMs ?? old?.eventStartMs ?? Date.now() + 600_000;
  const value: ResolvedReminderDraft = {
    details: input.details ?? old?.details ?? null,
    title: input.title ?? old?.title ?? '',
    eventStartMs: event,
    eventEndMs: input.eventEndMs ?? old?.eventEndMs ?? event + 1_800_000,
    dueAtMs: input.dueAtMs ?? old?.dueAtMs ?? event,
    alarmAtMs: input.alarmAtMs ?? old?.alarmAtMs ?? event,
    notes: input.notes ?? old?.notes ?? '',
    listName: '',
    listId: input.listId !== undefined ? input.listId : (old?.listId ?? null),
    mode: input.mode ?? old?.mode ?? 'Alarm',
    allDay: input.allDay ?? old?.allDay ?? false,
    zoneId: input.zoneId ?? old?.zoneId ?? deviceZone(),
    dueLinked: input.dueLinked ?? old?.dueLinked ?? true,
    alarmLinked: input.alarmLinked ?? old?.alarmLinked ?? true,
    sound: input.sound ?? old?.sound ?? settings.sound,
    vibration: input.vibration ?? old?.vibration ?? settings.vibration,
  };
  value.listName = value.listId ? (lists.get(value.listId)?.name ?? '') : '';
  if (value.allDay && input.scheduleIntent !== 'preserve') {
    const local = civilAt(event, value.zoneId).slice(0, 10) + 'T00:00:00';
    value.eventStartMs = convert({ zoneId: value.zoneId, local }).instantMs;
    value.eventEndMs = convert({ zoneId: value.zoneId, local: localAfterDays(local, 1) }).instantMs;
    if (value.dueLinked) value.dueAtMs = value.eventEndMs;
    if (value.alarmLinked && input.alarmAtMs == null)
      value.alarmAtMs = convert({
        zoneId: value.zoneId,
        local: local.slice(0, 10) + 'T09:00:00',
      }).instantMs;
  }
  return value;
}
type StoredSeries = Series & { createdAtMs: number };
const series = new Map<string, StoredSeries>();
function createSeries(
  id: string,
  template: ResolvedReminderDraft,
  recurrence: RecurrenceDraft,
  family = id,
): StoredSeries {
  const value: StoredSeries = {
    id,
    seriesId: family,
    revision: 1,
    state: 'Active',
    exhausted: false,
    template: clone(template),
    rule: {
      ...clone(recurrence),
      anchor: civilAt(template.eventStartMs, template.zoneId),
      zoneId: recurrence.zoneMode === 'pinned' ? template.zoneId : null,
      endExclusive: null,
    },
    registered: 2,
    pending: 0,
    upcoming: [],
    createdAtMs: Date.now(),
  };
  series.set(id, value);
  return value;
}
createSeries('daily', draft(items.find((item) => item.id === 'walk')!), {
  frequency: 'daily',
  interval: 1,
  zoneMode: 'floating',
});
createSeries('paused-series', draft(items.find((item) => item.id === 'paused')!), {
  frequency: 'daily',
  interval: 1,
  zoneMode: 'floating',
}).state = 'Paused';
items
  .filter((item) => item.segmentId && !item.nominalSlot)
  .forEach((item) => {
    item.nominalSlot = civilAt(item.eventStartMs, item.zoneId);
  });

/** Small civil recurrence fixture for visual previews; native tests remain authoritative. */
function slots(
  template: ResolvedReminderDraft,
  spec: Series['rule'],
  limit = 3,
  includeCurrentAllDay = true,
): SchedulePreview['upcoming'] {
  const after = Date.now();
  const zoneId = spec.zoneId ?? deviceZone(),
    anchor = new Date(civilMs(spec.anchor)),
    result: SchedulePreview['upcoming'] = [];
  const dueOffset = civilMs(civilAt(template.dueAtMs, template.zoneId)) - civilMs(spec.anchor);
  const alarmOffset = civilMs(civilAt(template.alarmAtMs, template.zoneId)) - civilMs(spec.anchor);
  let consumed = 0;
  for (let cycle = 0; cycle < 10_000 && result.length < limit; cycle++) {
    const base = new Date(anchor),
      candidates: Date[] = [];
    if (spec.frequency === 'daily') {
      base.setUTCDate(base.getUTCDate() + cycle * spec.interval);
      candidates.push(base);
    } else if (spec.frequency === 'weekly') {
      base.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7) + cycle * spec.interval * 7);
      (spec.weekdays ?? [((anchor.getUTCDay() + 6) % 7) + 1]).forEach((weekday) => {
        const date = new Date(base);
        date.setUTCDate(date.getUTCDate() + weekday - 1);
        candidates.push(date);
      });
    } else {
      base.setUTCDate(1);
      if (spec.frequency === 'yearly') {
        base.setUTCFullYear(anchor.getUTCFullYear() + cycle * spec.interval);
        base.setUTCMonth((spec.month ?? anchor.getUTCMonth() + 1) - 1);
      } else base.setUTCMonth(anchor.getUTCMonth() + cycle * spec.interval);
      const month = base.getUTCMonth();
      if (spec.frequency === 'monthlyOrdinal') {
        const weekday = (spec.weekday ?? 1) % 7;
        if (spec.ordinal === -1) {
          base.setUTCMonth(month + 1, 0);
          base.setUTCDate(base.getUTCDate() - ((base.getUTCDay() - weekday + 7) % 7));
        } else
          base.setUTCDate(
            1 + ((weekday - base.getUTCDay() + 7) % 7) + ((spec.ordinal ?? 1) - 1) * 7,
          );
      } else if (spec.frequency === 'lastWeekday') {
        base.setUTCMonth(month + 1, 0);
        while ([0, 6].includes(base.getUTCDay())) base.setUTCDate(base.getUTCDate() - 1);
      } else base.setUTCDate(spec.day ?? anchor.getUTCDate());
      if (base.getUTCMonth() === month) candidates.push(base);
    }
    for (const candidate of candidates.sort((a, b) => a.getTime() - b.getTime())) {
      if (candidate < anchor) continue;
      if (candidate.getUTCFullYear() > 9999) return result;
      const nominal = candidate.toISOString().slice(0, 19);
      if (
        (spec.endExclusive && nominal >= spec.endExclusive) ||
        (spec.until && nominal.slice(0, 10) > spec.until) ||
        (spec.count != null && ++consumed > spec.count)
      )
        return result;
      const event = convert({ zoneId, local: nominal });
      const alarm = convert({
        zoneId,
        local: new Date(candidate.getTime() + alarmOffset).toISOString().slice(0, 19),
      });
      if (template.mode === 'None') {
        const includeToday =
          template.allDay &&
          includeCurrentAllDay &&
          nominal.slice(0, 10) === civilAt(after, zoneId).slice(0, 10);
        if (!includeToday && event.instantMs <= after) continue;
      } else if (alarm.instantMs <= after) continue;
      result.push({
        nominalSlot: nominal,
        eventStartMs: event.instantMs,
        dueAtMs: convert({
          zoneId,
          local: new Date(candidate.getTime() + dueOffset).toISOString().slice(0, 19),
        }).instantMs,
        alarmAtMs: alarm.instantMs,
        adjusted: event.adjustment === 'gapForward' || alarm.adjustment === 'gapForward',
        zoneId,
      });
      if (result.length >= limit) break;
    }
  }
  return result;
}
const repeatTrash = new Map<string, { row: Occurrence; ids: string[] }>();
const seriesStops = new Map<string, string>();
function hiddenSeries(value: StoredSeries) {
  const group = repeatTrash.get(value.seriesId);
  return !!group && !group.row.seriesFamily?.fromDate;
}
function seriesView(value: StoredSeries): Series {
  const upcoming =
    value.state === 'Archived' || hiddenSeries(value)
      ? []
      : slots(value.template, value.rule, 10)
          .filter(
            (slot) =>
              !seriesStops.has(value.seriesId) ||
              slot.nominalSlot < seriesStops.get(value.seriesId)!,
          )
          .filter(
            (slot) =>
              !items.some(
                (item) =>
                  item.segmentId === value.id &&
                  item.nominalSlot === slot.nominalSlot &&
                  (item.completed || item.deleted || item.skipped || item.exception),
              ),
          )
          .slice(0, 3);
  return clone({
    ...value,
    familyRevision: value.revision,
    followingInTrash: repeatTrash.has(value.seriesId),
    template: {
      ...value.template,
      listName: value.template.listId ? (lists.get(value.template.listId)?.name ?? '') : '',
    },
    exhausted: !upcoming.length,
    upcoming,
    registered: value.state === 'Active' ? upcoming.length : 0,
  });
}
function familyViews(): RepeatFamily[] {
  const grouped = new Map<string, StoredSeries[]>();
  series.forEach(
    (value) =>
      !hiddenSeries(value) &&
      grouped.set(value.seriesId, [...(grouped.get(value.seriesId) ?? []), value]),
  );
  return [...grouped].map(([seriesId, members]) => {
    const current =
      [...members]
        .filter((member) => member.state !== 'Archived')
        .sort((a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id))[0] ?? members[0];
    const active = members.filter((member) => member.state !== 'Archived').map(seriesView);
    const upcoming = active
      .flatMap((member) =>
        member.upcoming.map((slot) => ({
          ...slot,
          segmentId: member.id,
          mode: member.template.mode,
          allDay: member.template.allDay,
        })),
      )
      .sort((a, b) => a.eventStartMs - b.eventStartMs || a.segmentId.localeCompare(b.segmentId))
      .slice(0, 3);
    return {
      seriesId,
      current: seriesView(current),
      state: !upcoming.length
        ? 'Ended'
        : active
              .filter((member) => member.upcoming.length)
              .every((member) => member.state === 'Paused')
          ? 'Paused'
          : 'Active',
      upcoming,
      unfinishedCount: items.filter(
        (item) =>
          members.some((member) => member.id === item.segmentId) &&
          !item.completed &&
          !item.deleted &&
          !item.skipped,
      ).length,
    };
  });
}
function view(item: Occurrence, now = Date.now()): Occurrence {
  const value = clone(item);
  const family = value.segmentId ? series.get(value.segmentId) : undefined;
  if (family) {
    value.familyRevision = family.revision;
    value.followingInTrash = repeatTrash.has(family.seriesId);
  }
  value.listName = value.listId ? (lists.get(value.listId)?.name ?? '') : '';
  value.overdueAtMs = value.routine ? null : overdueReference(value);
  value.quickSnoozeMinutes = settings.snoozeMinutes;
  value.overdue =
    value.overdueAtMs != null &&
    !value.completed &&
    !value.deleted &&
    !value.skipped &&
    value.deliveryState !== 'Paused' &&
    value.overdueAtMs < now;
  value.agendaAtMs =
    value.mode === 'None' ? value.eventStartMs : (value.nextAlertMs ?? value.alarmAtMs);
  const eventDay = civilAt(value.agendaAtMs, deviceZone()).slice(0, 10),
    currentDay = civilAt(now, deviceZone()).slice(0, 10);
  value.agendaGroup =
    value.completed || value.skipped
      ? 'completed'
      : value.overdue
        ? 'overdue'
        : eventDay < currentDay
          ? 'earlier'
          : eventDay;
  const kind = value.deleted ? 'Delete' : value.completed ? 'Done' : value.skipped ? 'Skip' : null;
  if (kind) {
    const times =
      value.history?.filter((entry) => entry.kind === kind).map((entry) => entry.atMs) ?? [];
    value.recordedActionAtMs =
      value.seriesFamily?.trashedAtMs ??
      value.routineFamily?.trashedAtMs ??
      (times.length ? Math.max(...times) : undefined);
    value.collectionAtMs = value.recordedActionAtMs ?? value.eventStartMs;
  }
  return value;
}
function sessionActions() {
  const members = items
    .filter(
      (item) =>
        item.deliveryState === 'Alerting' && !item.completed && !item.deleted && !item.skipped,
    )
    .map((item) => ({ occurrenceId: item.id, expectedGeneration: item.generation }));
  return members.length
    ? { sessionId: 'fixture-ringing-session', members, snoozeMinutes: settings.snoozeMinutes }
    : null;
}
function query(filter: ReminderFilter, cursor: string | null): ReminderPage {
  const now = Date.now(),
    start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const historical = ['completed', 'history', 'deleted'].includes(filter.view);
  const permission = review.get('reviewPermissions');
  const scheduledTarget = (item: Occurrence) => {
    if (
      historical ||
      permission === 'blocked' ||
      permission === 'app' ||
      (item.mode === 'Alarm' && ['exact', 'alarm-channel', 'mixed'].includes(permission ?? '')) ||
      (item.mode === 'Notification' &&
        !item.routine &&
        ['reminder-channel', 'mixed'].includes(permission ?? ''))
    )
      return null;
    return nextAlertTime(item, now);
  };
  let earliestScheduledAlertMs: number | null = null;
  let nextProjectionChangeAtMs = end.getTime();
  for (const item of items) {
    const target = scheduledTarget(item);
    if (target != null && (earliestScheduledAlertMs == null || target < earliestScheduledAlertMs))
      earliestScheduledAlertMs = target;
    if (!historical && !item.deleted && !item.completed && !item.skipped && !item.routine) {
      const boundary = (overdueReference(item) ?? 0) + 1;
      if (boundary > now) nextProjectionChangeAtMs = Math.min(nextProjectionChangeAtMs, boundary);
    }
  }
  const matches = (item: Occurrence) =>
    (!filter.search ||
      (item.title + ' ' + item.notes).toLowerCase().includes(filter.search.trim().toLowerCase())) &&
    (filter.listId === undefined || filter.listId === (item.listId ?? null)) &&
    (!filter.listName || filter.listName === item.listName) &&
    (!filter.deliveryIssuesOnly ||
      (item.mode !== 'None' &&
        ['Missed', 'TimedOut', 'Interrupted', 'Blocked', 'Failed'].includes(item.deliveryState))) &&
    (!filter.segmentId || filter.segmentId === item.segmentId) &&
    (!filter.seriesId || series.get(item.segmentId ?? '')?.seriesId === filter.seriesId);
  const families =
    filter.view === 'deleted'
      ? routines.trashRows().map((routineFamily) =>
          make(routineFamily.id, routineFamily.title, 0, {
            kind: 'RoutineFamily',
            routineFamily,
            deleted: true,
            revision: routineFamily.revision,
            listId: routineFamily.listId ?? null,
          }),
        )
      : [];
  const rows = [...items, ...families, ...[...repeatTrash.values()].map((g) => g.row)]
    .filter(
      (item) =>
        !retiredOccurrences.has(item.id) &&
        !(item.deliveryState === 'Paused' && !item.exception && item.alarmAtMs <= now),
    )
    .map((item) => view(item, now))
    .filter(
      (item) =>
        matches(item) &&
        (filter.view === 'deleted'
          ? item.deleted
          : !item.deleted &&
            (filter.view === 'completed'
              ? item.completed || (!!filter.includeSkipped && item.skipped)
              : filter.view === 'history'
                ? item.completed || item.skipped
                : filter.view === 'series'
                  ? !!filter.seriesId
                  : !item.completed && !item.skipped)) &&
        (filter.view !== 'overdue' || item.overdue) &&
        (!filter.overdueOnly || item.overdue) &&
        (filter.view !== 'today' ||
          (item.agendaAtMs >= start.getTime() && item.agendaAtMs < end.getTime())) &&
        (filter.view !== 'upcoming' || item.agendaAtMs >= end.getTime()),
    );
  const rank = (item: Occurrence) =>
    item.agendaGroup === 'overdue' ? 0 : item.agendaGroup === 'earlier' ? 1 : 2;
  const activeAnchor = (item: Occurrence) =>
    item.agendaGroup === 'overdue' ? (item.overdueAtMs ?? item.agendaAtMs) : item.agendaAtMs;
  rows.sort((a, b) =>
    ['completed', 'history', 'deleted'].includes(filter.view)
      ? (b.collectionAtMs ?? b.eventStartMs) - (a.collectionAtMs ?? a.eventStartMs) ||
        b.eventStartMs - a.eventStartMs ||
        a.id.localeCompare(b.id)
      : (['agenda', 'overdue', 'today', 'upcoming', 'attention'].includes(filter.view)
          ? rank(a) - rank(b) || activeAnchor(a) - activeAnchor(b)
          : a.eventStartMs - b.eventStartMs) || a.id.localeCompare(b.id),
  );
  const groups: Record<string, number> = {};
  rows.forEach((row) => {
    groups[row.agendaGroup] = (groups[row.agendaGroup] ?? 0) + 1;
  });
  const offset = Number(cursor ?? 0);
  return {
    items: rows.slice(offset, offset + 50).map((item) => ({
      ...item,
      isNext:
        earliestScheduledAlertMs != null && scheduledTarget(item) === earliestScheduledAlertMs,
    })),
    total: rows.length,
    nextCursor: offset + 50 < rows.length ? String(offset + 50) : null,
    groups,
    completedCount: items.filter((item) => !item.deleted && item.completed && matches(item)).length,
    earliestScheduledAlertMs,
    observedAtMs: now,
    nextProjectionChangeAtMs: Math.min(
      nextProjectionChangeAtMs,
      earliestScheduledAlertMs ?? end.getTime(),
    ),
  };
}
function addOccurrence(value: ResolvedReminderDraft, segment?: StoredSeries): Occurrence {
  const item = make(nextId(), value.title, 0, {
    ...value,
    listId: value.listId ?? null,
    history: [{ kind: 'Create', atMs: Date.now(), targetMs: value.alarmAtMs }],
    deliveryState: value.mode === 'None' ? 'NoAlert' : 'Scheduled',
    nextAlertMs: value.mode === 'None' ? null : value.alarmAtMs,
    ...(segment
      ? {
          segmentId: segment.id,
          nominalSlot: civilAt(value.eventStartMs, value.zoneId),
          seriesState: segment.state,
          repeatSummary: repeatLabel(segment.rule),
        }
      : {}),
  });
  items.push(item);
  return item;
}
function apply(command: Command): CommandResult {
  const routine = routines.apply(command);
  if (routine) return routine;
  const receipt = receipts.get(command.operationId);
  if (receipt) return clone(receipt);
  let result: CommandResult = { status: 'Applied' };
  if (command.kind === 'Settings') {
    if (command.expectedRevision !== settings.revision)
      return { status: 'Rejected', errorCode: 'STALE_REVISION' };
    const { kind: _kind, operationId: _operation, expectedRevision: _revision, ...patch } = command;
    settings = { ...settings, ...patch, revision: settings.revision + 1 };
  } else if (
    command.kind === 'DoneAll' ||
    command.kind === 'SnoozeAll' ||
    command.kind === 'PostponeAll'
  ) {
    const session = sessionActions();
    if (!session || command.expectedSessionId !== session.sessionId)
      return { status: 'Rejected', errorCode: 'STALE_SESSION' };
    if (command.kind === 'SnoozeAll' && command.snoozeMinutes !== settings.snoozeMinutes)
      return { status: 'Rejected', errorCode: 'STALE_SNOOZE_DURATION' };
    const captured = [
      ...new Map(command.members.map((member) => [member.occurrenceId, member])).values(),
    ];
    if (!captured.length || captured.length !== command.members.length)
      return { status: 'Rejected', errorCode: 'INVALID_SESSION_MEMBERS' };
    if (
      command.kind === 'PostponeAll' &&
      captured.some((member) => {
        const item = items.find((row) => row.id === member.occurrenceId);
        return !!item?.routine || item?.kind === 'RoutineFamily';
      })
    )
      return { status: 'Rejected', errorCode: 'ROUTINE_ACTION_REQUIRED' };
    const now = Date.now(),
      target =
        command.kind === 'PostponeAll' ? command.alarmAtMs : now + settings.snoozeMinutes * 60_000;
    if (command.kind === 'PostponeAll' && (!Number.isSafeInteger(target) || target <= now))
      return { status: 'Rejected', errorCode: 'INVALID_TARGET' };
    if (
      command.kind === 'PostponeAll' &&
      captured.some((member) => {
        const item = items.find((row) => row.id === member.occurrenceId);
        return (
          !item ||
          item.generation !== member.expectedGeneration ||
          item.deliveryState !== 'Alerting' ||
          item.completed ||
          item.deleted ||
          item.skipped
        );
      })
    )
      return { status: 'Rejected', errorCode: 'STALE_GENERATION' };
    let count = 0;
    const memberResults: NonNullable<CommandResult['memberResults']> = [];
    for (const member of captured) {
      const item = items.find((row) => row.id === member.occurrenceId);
      if (
        !item ||
        item.generation !== member.expectedGeneration ||
        item.deliveryState !== 'Alerting' ||
        item.completed ||
        item.deleted ||
        item.skipped
      ) {
        if (command.kind !== 'DoneAll')
          memberResults.push({
            occurrenceId: member.occurrenceId,
            generation: item?.generation ?? member.expectedGeneration,
            status: 'Superseded',
          });
        continue;
      }
      item.generation++;
      count++;
      if (command.kind === 'DoneAll') {
        item.completed = true;
        item.revision++;
        item.deliveryState = 'Completed';
        item.nextAlertMs = null;
      } else {
        item.deliveryState = 'Scheduled';
        item.nextAlertMs = target;
        item.alertAdjustment = command.kind === 'PostponeAll' ? 'Postponed' : 'Snoozed';
        item.exception = !!item.segmentId;
        memberResults.push({
          occurrenceId: item.id,
          generation: item.generation,
          status: 'Scheduled',
          targetMs: target,
        });
      }
      item.history ??= [];
      item.history.push({
        kind:
          command.kind === 'DoneAll'
            ? 'Done'
            : command.kind === 'PostponeAll'
              ? 'Postpone'
              : 'Snooze',
        atMs: now,
        targetMs: command.kind !== 'DoneAll' ? target : null,
      });
    }
    result = {
      status:
        count === captured.length
          ? command.kind !== 'DoneAll'
            ? 'Scheduled'
            : 'Applied'
          : count
            ? 'Partial'
            : 'Rejected',
      count,
      ...(command.kind !== 'DoneAll' ? { memberResults } : {}),
      ...(count ? {} : { errorCode: 'STALE_GENERATION' }),
    };
  } else if (
    command.kind === 'CreateList' ||
    command.kind === 'RenameList' ||
    command.kind === 'RemoveList'
  ) {
    const old = command.kind === 'CreateList' ? null : lists.get(command.listId);
    if (command.kind !== 'CreateList' && !old)
      return { status: 'Rejected', errorCode: 'NOT_FOUND', errorMessage: 'This list was removed.' };
    if (command.kind !== 'CreateList' && old!.revision !== command.expectedRevision)
      return { status: 'Rejected', errorCode: 'STALE_REVISION' };
    if (command.kind === 'RemoveList') {
      lists.delete(command.listId);
      items
        .filter((item) => item.listId === command.listId)
        .forEach((item) => {
          item.listId = null;
          item.listName = '';
          item.revision++;
        });
      series.forEach((member) => {
        if (member.template.listId === command.listId) {
          member.template.listId = null;
          member.template.listName = '';
          member.revision++;
        }
      });
    } else {
      const name = command.name.trim();
      if (!name || name.length > 60)
        return {
          status: 'Rejected',
          errorField: 'name',
          errorMessage: 'Enter a list name of up to 60 characters.',
        };
      if (
        [...lists.values()].some(
          (list) =>
            list.id !== old?.id && list.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
        )
      )
        return {
          status: 'Rejected',
          errorField: 'name',
          errorMessage: 'A list with this name already exists.',
        };
      const list: ListRecord = {
        id: old?.id ?? nextId(),
        name,
        revision: (old?.revision ?? 0) + 1,
        overdueCount: 0,
      };
      lists.set(list.id, list);
      result.list = clone(list);
    }
  } else if (command.kind === 'Create' || command.kind === 'CreateSeries') {
    if (!command.title.trim())
      return { status: 'Rejected', errorField: 'title', errorMessage: 'Enter a title.' };
    if (command.listId && !lists.has(command.listId))
      return {
        status: 'Rejected',
        errorField: 'listId',
        errorMessage: 'This list was removed. Choose an existing list or No list.',
      };
    const value = draft(command),
      segment =
        command.kind === 'CreateSeries'
          ? createSeries(nextId(), value, command.recurrence)
          : undefined;
    const item = addOccurrence(value, segment);
    result = {
      status: value.mode === 'None' ? 'Applied' : 'Scheduled',
      occurrence: view(item),
      ...(segment ? { segmentId: segment.id } : {}),
    };
  } else if ('occurrenceId' in command) {
    const item = items.find((row) => row.id === command.occurrenceId);
    if (!item) return { status: 'Rejected', errorCode: 'NOT_FOUND' };
    if ('expectedRevision' in command && item.revision !== command.expectedRevision)
      return { status: 'Rejected', errorCode: 'STALE_REVISION' };
    if ('expectedGeneration' in command && item.generation !== command.expectedGeneration)
      return { status: 'Rejected', errorCode: 'STALE_GENERATION' };
    if (command.kind === 'Postpone' && (item.routine || item.kind === 'RoutineFamily'))
      return { status: 'Rejected', errorCode: 'ROUTINE_ACTION_REQUIRED' };
    if (command.kind === 'Purge') {
      if (!item.deleted)
        return {
          status: 'Rejected',
          errorCode: 'INVALID_INPUT',
          errorMessage: 'Only reminders in Trash can be deleted permanently.',
        };
      items.splice(items.indexOf(item), 1);
      receipts.set(command.operationId, result);
      changed();
      return clone(result);
    }
    if (
      command.kind === 'Snooze' &&
      command.expectedSnoozeMinutes != null &&
      command.expectedSnoozeMinutes !== settings.snoozeMinutes
    )
      return { status: 'Rejected', errorCode: 'STALE_SNOOZE_DURATION' };
    if (
      (command.kind === 'Snooze' ||
        command.kind === 'Postpone' ||
        command.kind === 'CompleteDelivery') &&
      (item.completed || item.deleted || item.skipped || item.mode === 'None')
    )
      return { status: 'Rejected', errorCode: 'INACTIVE_OCCURRENCE' };
    if (command.kind === 'Edit') {
      if (command.listId && !lists.has(command.listId))
        return {
          status: 'Rejected',
          errorField: 'listId',
          errorMessage: 'This list was removed. Choose an existing list or No list.',
        };
      const edited = draft(command, item);
      if (edited.alarmAtMs !== item.alarmAtMs || edited.mode !== item.mode) {
        item.generation++;
        item.nextAlertMs = edited.mode === 'None' ? null : edited.alarmAtMs;
        item.alertAdjustment = undefined;
        item.deliveryState = edited.mode === 'None' ? 'NoAlert' : 'Scheduled';
      }
      Object.assign(item, edited);
      item.revision++;
    }
    if (['Done', 'Reopen', 'Delete', 'UndoDelete', 'Skip'].includes(command.kind)) {
      if (command.kind === 'Done') item.completed = true;
      if (command.kind === 'Reopen') {
        item.completed = false;
        item.skipped = false;
      }
      if (command.kind === 'Delete') item.deleted = true;
      if (command.kind === 'UndoDelete') item.deleted = false;
      if (command.kind === 'Skip') item.skipped = true;
      item.revision++;
      item.generation++;
      item.deliveryState = item.deleted
        ? 'Deleted'
        : item.completed
          ? 'Completed'
          : item.skipped
            ? 'Skipped'
            : item.mode === 'None'
              ? 'NoAlert'
              : item.alarmAtMs > Date.now()
                ? 'Scheduled'
                : 'Missed';
      item.nextAlertMs = item.deliveryState === 'Scheduled' ? item.alarmAtMs : null;
    }
    if (command.kind === 'Stop' || command.kind === 'CompleteDelivery') {
      item.completed = true;
      item.revision++;
      item.deliveryState = 'Completed';
      item.nextAlertMs = null;
      item.generation++;
    }
    if (command.kind === 'Postpone' || command.kind === 'Snooze') {
      item.nextAlertMs =
        command.kind === 'Postpone'
          ? command.alarmAtMs!
          : Date.now() + settings.snoozeMinutes * 60_000;
      item.deliveryState = 'Scheduled';
      item.generation++;
      item.alertAdjustment = command.kind === 'Postpone' ? 'Postponed' : 'Snoozed';
      item.exception = !!item.segmentId;
    }
    item.history ??= [];
    item.history.push({
      kind: command.kind === 'Stop' || command.kind === 'CompleteDelivery' ? 'Done' : command.kind,
      atMs: Date.now(),
      targetMs: ['Postpone', 'Snooze'].includes(command.kind) ? item.nextAlertMs : null,
    });
    result = {
      status:
        ['Edit', 'Postpone', 'Snooze'].includes(command.kind) && item.nextAlertMs
          ? 'Scheduled'
          : 'Applied',
      occurrence: view(item),
    };
  } else if ('segmentId' in command) {
    const old = series.get(command.segmentId);
    if (!old) return { status: 'Rejected', errorCode: 'NOT_FOUND' };
    if (old.revision !== command.expectedRevision)
      return { status: 'Rejected', errorCode: 'STALE_REVISION' };
    const family = [...series.values()].filter(
      (member) => member.seriesId === old.seriesId && member.state !== 'Archived',
    );
    if (
      command.kind === 'TrashSeries' ||
      command.kind === 'TrashFollowing' ||
      command.kind === 'EndSeries'
    ) {
      const source = items.find((row) => row.id === command.sourceOccurrenceId);
      const from = command.kind === 'TrashFollowing' ? source?.nominalSlot : undefined;
      if (command.kind === 'TrashFollowing' && !from)
        return { status: 'Rejected', errorCode: 'NOT_FOUND' };
      const affected = items.filter(
        (row) =>
          row.segmentId &&
          series.get(row.segmentId)?.seriesId === old.seriesId &&
          !retiredOccurrences.has(row.id) &&
          (command.kind === 'EndSeries'
            ? row.eventStartMs > Date.now() && !row.completed && !row.skipped && !row.deleted
            : !from || (row.nominalSlot ?? '') >= from),
      );
      affected.forEach((row) => retiredOccurrences.add(row.id));
      old.revision++;
      if (command.kind === 'EndSeries') seriesStops.set(old.seriesId, '');
      else {
        if (from) seriesStops.set(old.seriesId, from);
        const row = make(old.seriesId, old.template.title, 0, {
          kind: 'SeriesFamily',
          deleted: true,
          revision: old.revision,
          listId: old.template.listId,
          seriesFamily: {
            segmentId: old.id,
            count: affected.length,
            trashedAtMs: Date.now(),
            fromDate: from?.slice(0, 10) ?? null,
          },
        });
        repeatTrash.set(old.seriesId, { row, ids: affected.map((r) => r.id) });
      }
    } else if (command.kind === 'RestoreSeries' || command.kind === 'PurgeSeries') {
      const group = repeatTrash.get(old.seriesId);
      if (!group) return { status: 'Rejected', errorCode: 'NOT_FOUND' };
      if (command.kind === 'RestoreSeries') {
        group.ids.forEach((id) => retiredOccurrences.delete(id));
        if (group.row.seriesFamily?.fromDate) seriesStops.delete(old.seriesId);
      } else if (!group.row.seriesFamily?.fromDate)
        family.forEach((member) => series.delete(member.id));
      repeatTrash.delete(old.seriesId);
      old.revision++;
    } else if (command.kind === 'PauseSeries' || command.kind === 'ResumeSeries') {
      const state = command.kind === 'PauseSeries' ? 'Paused' : 'Active';
      family.forEach((member) => {
        member.state = state;
        member.revision++;
      });
      items
        .filter(
          (item) =>
            family.some((member) => member.id === item.segmentId) &&
            !item.completed &&
            !item.deleted &&
            !item.skipped &&
            !item.exception,
        )
        .forEach((item) => {
          item.seriesState = state;
          if (
            state === 'Active' &&
            item.deliveryState === 'Paused' &&
            item.alarmAtMs <= Date.now() &&
            !item.alertAdjustment
          ) {
            retiredOccurrences.add(item.id);
            return;
          }
          item.deliveryState =
            state === 'Paused'
              ? 'Paused'
              : item.mode === 'None'
                ? 'NoAlert'
                : item.alarmAtMs > Date.now()
                  ? 'Scheduled'
                  : 'Missed';
          item.nextAlertMs = item.deliveryState === 'Scheduled' ? item.alarmAtMs : null;
        });
      result.segmentId = old.id;
    } else if ('recurrence' in command) {
      if (command.listId && !lists.has(command.listId))
        return {
          status: 'Rejected',
          errorField: 'listId',
          errorMessage: 'This list was removed. Choose an existing list or No list.',
        };
      if (command.scheduleIntent === 'preserve') {
        const from = command.kind === 'EditFollowing' ? command.nominalSlot : undefined;
        const fields = {
          title: command.title,
          notes: command.notes,
          listId: command.listId,
          ...(command.details !== undefined ? { details: command.details } : {}),
        };
        for (const member of family) {
          if (!from || member.rule.anchor >= from) Object.assign(member.template, fields);
          member.revision++;
        }
        for (const item of items) {
          if (
            !item.exception &&
            !item.completed &&
            !item.deleted &&
            !item.skipped &&
            family.some((member) => member.id === item.segmentId) &&
            (!from || (item.nominalSlot ?? '') >= from)
          ) {
            Object.assign(item, fields);
            item.revision++;
          }
        }
        result = { status: 'Applied', segmentId: old.id };
      } else {
        const paused = old.state === 'Paused';
        if (command.kind === 'EditFollowing') {
          old.rule.endExclusive = command.nominalSlot ?? null;
          old.revision++;
        } else
          family.forEach((member) => {
            member.state = 'Archived';
            member.revision++;
          });
        const next = createSeries(nextId(), draft(command), command.recurrence, old.seriesId);
        next.state = paused ? 'Paused' : 'Active';
        items
          .filter(
            (item) =>
              family.some((member) => member.id === item.segmentId) &&
              !item.exception &&
              !item.completed &&
              !item.deleted &&
              !item.skipped &&
              (command.kind !== 'EditFollowing' ||
                (item.nominalSlot ?? '') >= (command.nominalSlot ?? '')),
          )
          .forEach((item) => {
            retiredOccurrences.add(item.id);
            item.nextAlertMs = null;
          });
        const item = addOccurrence(next.template, next);
        if (next.state === 'Paused') {
          item.deliveryState = 'Paused';
          item.nextAlertMs = null;
        }
        result = {
          status: next.state === 'Paused' ? 'Applied' : 'Scheduled',
          segmentId: next.id,
          occurrence: view(item),
        };
      }
    }
  }
  receipts.set(command.operationId, clone(result));
  changed();
  return clone(result);
}
if (review.get('reviewText') === 'unbroken')
  items.find((item) => item.id === 'review')!.title = 'P10C' + 'MMMM'.repeat(24);
if (review.get('reviewTimeEdges') === '1') {
  const tied = review.get('reviewTie') === '1';
  const title = 'P10C · 提交';
  const offset = new Date(today).setHours(23, 59) - today.getTime();
  items.splice(
    0,
    items.length,
    make('first', title, offset, { listName: 'Work', listId: 'work' }),
    make('second', tied ? title : 'Midnight', offset + (tied ? 0 : 60_000), {
      listName: 'Personal',
      listId: 'personal',
    }),
  );
}
const nextFixture = review.get('reviewNext');
if (nextFixture) {
  series.clear();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const following = new Date(tomorrow);
  following.setDate(following.getDate() + 1);
  const target = tomorrow.getTime() - today.getTime();
  items.splice(
    0,
    items.length,
    ...Array.from({ length: nextFixture === 'paged' ? 48 : 0 }, (_, index) =>
      make(`p4-old-${index}`, `Earlier quiet item ${index + 1}`, -dayMs, {
        mode: 'None',
        deliveryState: 'NoAlert',
        nextAlertMs: null,
      }),
    ),
    make('p4-blocked', 'Blocked earlier alert', target - 3_600_000, {
      deliveryState: 'Blocked',
      nextAlertMs: null,
    }),
    make('p4-winner-a', 'First tied alert', target),
    make('p4-winner-b', 'Second tied alert', target),
    make('p4-later', 'Later alert', following.getTime() - today.getTime(), {
      listId: 'work',
      listName: 'Work',
    }),
  );
}
if (review.get('reviewAgenda') === 'empty') items.splice(0, items.length);
const preparedBackups = new Map<string, ImportPreview>();
const backupReceipts = new Set<string>();
const preview = {
  getWidgetSupport: async () => ({ pinSupported: false, instanceCount: 0 }),
  openWidgetSetup: async () => {
    throw new Error('Widget placement requires the Android app.');
  },
  chooseExercisePhoto: async () => {
    throw new Error('Photo selection requires the Android app.');
  },
  getExerciseImage: async () => null,
  releaseExerciseImage: async () => true,
  prepareBackupExport: async () => ({
    uri: 'memory://backup/remilo-backup.zip',
    imageCount: 2,
    bytes: 240,
  }),
  saveBackupCopy: async () =>
    review.get('reviewSaveCopy') === 'failed'
      ? 'writeFailed'
      : review.get('reviewSaveCopy') === 'cancel'
        ? 'cancelled'
        : 'saved',
  wasBackupSaveInterrupted: async () => review.get('reviewSaveCopy') === 'interrupted',
  prepareBackupImport: async (uri: string) => {
    if (!['memory://backup/remilo-backup.zip', 'memory://backup/replacement'].includes(uri))
      throw new Error('Invalid synthetic backup.');
    const items =
      review.get('reviewBackup') === 'lists' || uri === 'memory://backup/replacement'
        ? []
        : [
            {
              id: 'backup-dentist',
              title: 'Book the dentist',
              conflict: true,
              futureAlert: true,
            },
            {
              id: 'backup-plants',
              title: 'Water the plants',
              conflict: false,
              futureAlert: false,
            },
          ];
    if (items.length && review.get('reviewBackupPages') === '1')
      for (let i = 1; i <= 30; i++)
        items.push({ ...items[0], id: 'conflict-' + i, title: 'Conflict ' + i });
    const content: ImportPreview = {
      count: items.length,
      items,
      lists: [{ id: 'backup-home', name: 'Home', restoredName: 'Home', conflict: false }],
    };
    const handle = nextId();
    preparedBackups.set(handle, content);
    return { ...clone(content), imageCount: items.length, handle };
  },
  releasePreparedImport: async (handle: string) => preparedBackups.delete(handle),
  applyPreparedImport: async (
    handle: string,
    copies: string[],
    operationId: string,
  ): Promise<CommandResult> => {
    if (backupReceipts.has(operationId)) return { status: 'Applied', retry: true };
    const backup = preparedBackups.get(handle);
    if (!backup) return { status: 'Rejected' };
    backupReceipts.add(operationId);
    if (review.get('reviewBackup') === 'lost-reply')
      throw new Error('Synthetic backup reply lost.');
    const preserved = backup.items.filter(
      (item) => item.conflict && !copies.includes(item.id),
    ).length;
    return { status: 'Applied', added: backup.count - preserved, preserved };
  },
  queryRoutines: routines.queryRoutines,
  getRoutineSession: routines.getRoutineSession,
  queryRoutineHistory: routines.queryRoutineHistory,
  previewRoutine: routines.previewRoutine,
  createOperationId: () => 'preview-operation-' + nextId(),
  takeQuickAdd: () => {
    const pending = shortcutPending;
    shortcutPending = false;
    return pending;
  },
  getTimeDisplayPreferences: async () => {
    if (languageUnavailable) {
      languageUnavailable = false;
      throw new Error('Synthetic preview: language unavailable.');
    }
    return timePreferences();
  },
  addListener: (event: string, fn: (() => void) | ((snapshot: SoundPreviewSnapshot) => void)) => {
    if (event === 'onQuickAdd') {
      const callback = fn as () => void;
      shortcutListeners.add(callback);
      return { remove: () => shortcutListeners.delete(callback) };
    }
    if (event === 'onHistoryProgress') return { remove: () => {} };
    if (event === 'onTimeDisplayPreferencesChanged') {
      const callback = fn as (
        value: import('../../modules/remilo-alarm/src/RemiloAlarm.types').TimeDisplayPreferences,
      ) => void;
      timeListeners.add(callback);
      return {
        remove: () => {
          timeListeners.delete(callback);
        },
      };
    }
    if (event === 'onSoundPreviewState') {
      const callback = fn as (snapshot: SoundPreviewSnapshot) => void;
      soundListeners.add(callback);
      return {
        remove: () => {
          soundListeners.delete(callback);
        },
      };
    }
    const callback = fn as () => void;
    listeners.add(callback);
    return {
      remove: () => {
        listeners.delete(callback);
      },
    };
  },
  getSettings: async () => clone(settings),
  getCapabilities: async () => {
    const permissionFixture = review.get('reviewPermissions');
    capabilityReads++;
    if (
      permissionFixture === 'error' ||
      (permissionFixture === 'retry' && capabilityReads <= 2) ||
      (permissionFixture === 'refresh-error' && capabilityReads > 1)
    )
      throw new Error('Synthetic preview: permissions could not be checked.');
    const activeSessionActions = sessionActions();
    const allowed = permissionFixture !== 'blocked';
    return {
      exactAlarms: allowed && permissionFixture !== 'exact' && permissionFixture !== 'mixed',
      notifications: allowed && permissionFixture !== 'app',
      channelEnabled: allowed && permissionFixture !== 'alarm-channel',
      notificationChannelEnabled:
        allowed && permissionFixture !== 'reminder-channel' && permissionFixture !== 'mixed',
      routineChannelEnabled:
        permissionFixture === 'unknown'
          ? undefined
          : allowed && permissionFixture !== 'routine-channel',
      routineChannelQuiet: true,
      fullScreen: allowed && permissionFixture !== 'full-screen' && permissionFixture !== 'mixed',
      unlocked: true,
      observedAtMs: Date.now(),
      activeSessionId: activeSessionActions?.sessionId ?? '',
      activeSessionActions,
    };
  },
  getTimeZones: async (atMs: number) => zones(atMs),
  convertTime: async (input: TimeConversionInput) => convert(input),
  resolvePostponeTime: async (input: PostponeTimeInput) => resolvePostponeTime(input),
  historyTargets: async (filter: ReminderFilter) => {
    const targets: Occurrence[] = [];
    let page = query(filter, null);
    targets.push(...page.items);
    while (page.nextCursor) {
      page = query(filter, page.nextCursor);
      targets.push(...page.items);
    }
    return targets;
  },
  applyHistoryBatch: async (_id: string, commands: Command[]): Promise<CommandResult[]> => {
    const results: CommandResult[] = [];
    for (const command of commands) {
      try {
        results.push(await preview.applyCommand(command));
      } catch {
        break;
      }
    }
    return results;
  },
  queryReminders: async (filter: ReminderFilter, cursor: string | null) => {
    if (
      filter.view === 'completed' &&
      cursor &&
      review.get('reviewHistoryAppendFailure') === '1' &&
      historyAppendFailures < 2
    ) {
      // The production query retries once before exposing its page retry.
      historyAppendFailures++;
      throw new Error('Synthetic preview: the next History page did not load.');
    }
    return query(filter, cursor);
  },
  getOccurrence: async (id: string) => {
    const item = items.find((row) => row.id === id);
    return item && !retiredOccurrences.has(id) ? view(item) : null;
  },
  getLists: async () => clone(queryLists()),
  queryLists: async () => clone(queryLists()),
  querySeries: async () =>
    [...series.values()].filter((value) => value.state !== 'Archived').map(seriesView),
  queryRepeatFamilies: async () => clone(familyViews()),
  getSeries: async (id: string) => {
    const value = series.get(id);
    return value && !hiddenSeries(value) ? seriesView(value) : null;
  },
  getSeriesDraft: async (id: string, nominal: string) => {
    const value = series.get(id);
    if (!value) throw new Error('Repeat unavailable.');
    const eventStartMs = convert({
        zoneId: value.rule.zoneId ?? deviceZone(),
        local: nominal,
      }).instantMs,
      delta = eventStartMs - value.template.eventStartMs;
    return {
      template: draft({
        ...value.template,
        eventStartMs,
        eventEndMs: value.template.eventEndMs + delta,
        dueAtMs: value.template.dueAtMs + delta,
        alarmAtMs: value.template.alarmAtMs + delta,
      }),
      remainingCount: value.rule.count ?? null,
    };
  },
  previewSchedule: async (input: SchedulePreviewInput): Promise<SchedulePreview> => {
    const value = draft(input),
      upcoming = input.recurrence
        ? slots(
            value,
            {
              ...input.recurrence,
              anchor: civilAt(value.eventStartMs, value.zoneId),
              zoneId: input.recurrence.zoneMode === 'pinned' ? value.zoneId : null,
              endExclusive: null,
            },
            3,
            !input.editingSeries,
          )
        : [];
    return {
      eventStartMs: value.eventStartMs,
      eventEndMs: value.eventEndMs,
      dueAtMs: value.dueAtMs,
      alarmAtMs: value.alarmAtMs,
      warnings: upcoming.some((slot) => slot.adjusted)
        ? ['A clock change adjusts a preview time.']
        : [],
      upcoming,
    };
  },
  applyCommand: async (command: Command) => {
    if (review.get('reviewSaving') === '1')
      await new Promise((resolve) => setTimeout(resolve, 2600));
    if (review.get('reviewEditorStale') === '1' && !editorRemoteChange && command.kind === 'Edit') {
      const current = items.find((item) => item.id === command.occurrenceId);
      if (current) {
        editorRemoteChange = true;
        current.revision++;
        current.title = 'Updated from another screen';
      }
    }
    const result = apply(command);
    if (
      (review.get('reviewLostReply') === '1' ||
        (review.get('reviewHistoryLost17') === '1' &&
          command.kind === 'Delete' &&
          command.occurrenceId === 'history-017')) &&
      result.status !== 'Rejected' &&
      !lostReplies.has(command.operationId)
    ) {
      lostReplies.add(command.operationId);
      throw new Error(
        'Synthetic preview: the change was applied but its reply was lost. Retry the same change.',
      );
    }
    return result;
  },
  reconcile: async () => {},
  openSettings: async () => {},
  scheduleTestAlarm: async (operationId: string): Promise<CommandResult> => {
    const result = apply({
      kind: 'Create',
      operationId,
      title: 'Test alarm',
      eventStartMs: Date.now() + 15_000,
    });
    if (review.get('reviewLostReply') === '1' && !lostReplies.has(operationId)) {
      lostReplies.add(operationId);
      throw new Error('Synthetic preview: test reply lost.');
    }
    return result;
  },
  // Synthetic titles for scrolling and wrapping. Android supplies the real catalog.
  getPhoneAlarmSounds: async () =>
    [
      'Amber sky',
      'Bell tower',
      'Birdsong',
      'Bright start',
      'Early light',
      'Garden bells',
      'Hillside',
      'Morning tide',
      'Open window',
      'Pebbles',
      'Silver mist',
      'Soft morning chimes',
      'Wind chimes',
    ].map((title, index) => ({ id: `android:fixture${String(index).padStart(5, '0')}`, title })),
  previewSound: async (
    sound: SoundPreviewSnapshot['sound'],
    requestId: string,
  ): Promise<SoundPreviewSnapshot> => {
    soundPreview = { sound, requestId, state: 'Failed', reason: 'SyntheticPreview' };
    soundChanged();
    return clone(soundPreview);
  },
  stopSoundPreview: async (requestId: string): Promise<SoundPreviewSnapshot | null> => {
    if (soundPreview?.requestId === requestId) {
      soundPreview = { ...soundPreview, state: 'Ended', reason: 'Stopped' };
      soundChanged();
    }
    return clone(soundPreview);
  },
  getSoundPreview: async (): Promise<SoundPreviewSnapshot | null> => clone(soundPreview),
  getDiagnostics: async () => ({
    states: items.reduce<Record<string, number>>(
      (counts, item) => ({
        ...counts,
        [item.deliveryState]: (counts[item.deliveryState] ?? 0) + 1,
      }),
      {},
    ),
    pendingOperations: 0,
  }),
  exportBackup: async () =>
    JSON.stringify({
      format: 'Remilo synthetic preview',
      reminders: items.map((item) => view(item)),
    }),
  previewImport: async (_json: string): Promise<ImportPreview> => {
    throw new Error('File restoration requires the Android app.');
  },
  importBackup: async (): Promise<CommandResult> => ({
    status: 'Rejected',
    errorMessage: 'File restoration requires the Android app.',
  }),
};
// Let an isolated browser test hold or reject individual reads and trigger a native-style
// invalidation. This adapter and all its data exist only in the opt-in web fixture.
if (review.get('reviewControlled') === '1')
  window.dispatchEvent(
    new CustomEvent('remilo-preview', { detail: { preview, changed, quickAdd } }),
  );

export default preview;
