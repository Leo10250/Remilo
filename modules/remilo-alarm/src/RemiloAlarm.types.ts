export type PhoneAlarmSound = { id: `android:${string}`; title: string };
export type AlarmSound =
  | 'shuffle'
  | 'remilo'
  | 'daybreak'
  | 'bamboo'
  | 'crystal'
  | 'beacon'
  | 'system'
  | PhoneAlarmSound['id'];

export type SoundPreviewSnapshot = {
  requestId: string;
  sound: AlarmSound;
  state: 'Starting' | 'Playing' | 'Ended' | 'Interrupted' | 'Failed';
  actualSound?: AlarmSound;
  reason?: string;
};
export type LanguagePreference = 'system' | 'en' | 'zh-Hans';
export type SupportedLanguage = 'en' | 'zh-Hans';
export type TimeDisplayPreferences = {
  uses24HourClock: boolean;
  deviceZoneId?: string;
  localeTag: string;
  languagePreference?: LanguagePreference;
  resolvedLanguage?: SupportedLanguage;
};
export type RemiloAlarmModuleEvents = {
  onHistoryProgress: (params: { id: string; done: number }) => void;
  onChange: (params: Record<string, never>) => void;
  onQuickAdd: (params: Record<string, never>) => void;
  onSoundPreviewState: (snapshot: SoundPreviewSnapshot) => void;
  onTimeDisplayPreferencesChanged: (preferences: TimeDisplayPreferences) => void;
};
export type ListRecord = { id: string; name: string; revision: number; overdueCount: number };
export type SessionActionMember = { occurrenceId: string; expectedGeneration: number };
export type SessionActions = {
  sessionId: string;
  members: SessionActionMember[];
  snoozeMinutes: number;
};
export type Capabilities = {
  exactAlarms: boolean;
  notifications: boolean;
  channelEnabled: boolean;
  fullScreen: boolean;
  unlocked: boolean;
  observedAtMs: number;
  activeSessionId: string;
  notificationChannelEnabled: boolean;
  activeSessionActions: SessionActions | null;
  routineChannelEnabled?: boolean;
  routineChannelQuiet?: boolean;
};
export type SavedSchedule = {
  eventStartMs: number;
  eventEndMs: number;
  dueAtMs: number;
  alarmAtMs: number;
  zoneId: string;
  dueLinked: boolean;
  alarmLinked: boolean;
  allDay: boolean;
};
export type AdditionalDetails = {
  startMs?: number;
  endMs?: number;
  deadlineMs?: number;
  legacy?: SavedSchedule;
};
export type ReminderDraft = {
  details?: AdditionalDetails | null;
  scheduleIntent?: 'preserve' | 'set';
  title: string;
  alarmAtMs?: number;
  eventStartMs?: number;
  eventEndMs?: number;
  dueAtMs?: number;
  notes?: string;
  listName?: string;
  listId?: string | null;
  mode?: 'Alarm' | 'Notification' | 'None';
  allDay?: boolean;
  zoneId?: string;
  dueLinked?: boolean;
  alarmLinked?: boolean;
  sound?: AlarmSound;
  vibration?: boolean;
};
export type HistoryEntry = {
  kind: string;
  atMs: number;
  targetMs: number | null;
};
export type ResolvedReminderDraft = Omit<
  Required<ReminderDraft>,
  'listId' | 'details' | 'scheduleIntent'
> &
  Pick<ReminderDraft, 'listId' | 'details'>;
export type Occurrence = ResolvedReminderDraft & {
  kind?: 'RoutineFamily' | 'SeriesFamily';
  seriesFamily?: {
    segmentId: string;
    fromDate?: string | null;
    zoneId?: string | null;
    count: number;
    trashedAtMs: number;
  };
  familyRevision?: number;
  followingInTrash?: boolean;
  routineFamily?: RoutinePlan & { recordedDays: number; trashedAtMs: number };
  id: string;
  completed: boolean;
  deleted: boolean;
  revision: number;
  nextAlertMs: number | null;
  /** Confirmed by the active page's global eligible-alert projection. */
  isNext?: boolean;
  generation: number;
  deliveryState: string;
  /** Scheduled notification under the current inexact delivery policy. */
  approximateNotification?: boolean;
  overdue: boolean;
  history?: HistoryEntry[];
  segmentId: string | null;
  nominalSlot: string | null;
  exception: boolean;
  skipped: boolean;
  seriesId?: string | null;
  seriesState: string | null;
  repeatSummary: string | null;
  agendaGroup: string;
  repeatRule?: RecurrenceDraft | null;
  alertAdjustment?: 'Snoozed' | 'Postponed' | null;
  collectionAtMs?: number;
  /** Latest matching terminal action, when recorded. The schedule is never a fallback. */
  recordedActionAtMs?: number;
  /** Native browsing anchor; independent of delivery confirmation and audibility. */
  agendaAtMs: number;
  /** Authored completion boundary; Snooze/Postpone never move it. */
  overdueAtMs: number | null;
  routine?: RoutineProgress | null;
  /** Current globally mirrored native duration, including before first unlock. */
  quickSnoozeMinutes: number;
};
export type HistoryTarget = Pick<
  Occurrence,
  'id' | 'title' | 'revision' | 'completed' | 'deleted' | 'skipped' | 'segmentId' | 'seriesFamily'
> & {
  routine?: boolean | Occurrence['routine'];
  routineFamily?: Pick<
    NonNullable<Occurrence['routineFamily']>,
    'id' | 'revision' | 'recordedDays'
  >;
};
export type ReminderFilter = {
  view:
    | 'agenda'
    | 'overdue'
    | 'completed'
    | 'today'
    | 'upcoming'
    | 'attention'
    | 'all'
    | 'series'
    | 'history'
    | 'deleted';
  search?: string;
  listId?: string | null;
  listName?: string;
  deliveryIssuesOnly?: boolean;
  overdueOnly?: boolean;
  segmentId?: string;
  seriesId?: string;
  includeSkipped?: boolean;
};
export type RoutineTrashRow = Occurrence & {
  kind: 'RoutineFamily';
  routineFamily: RoutinePlan & { recordedDays: number; trashedAtMs: number };
};
export type ReminderPage = {
  items: (Occurrence | RoutineTrashRow)[];
  nextCursor: string | null;
  total: number;
  groups: Record<string, number>;
  completedCount: number;
  earliestScheduledAlertMs: number | null;
  observedAtMs: number;
  nextProjectionChangeAtMs: number;
};
export type CreateCommand = ReminderDraft & {
  kind: 'Create';
  operationId: string;
  alarmAtMs?: number;
};
export type DeliveryCommand = {
  kind: 'Stop' | 'CompleteDelivery' | 'Snooze' | 'Postpone';
  operationId: string;
  occurrenceId: string;
  expectedGeneration: number;
  alarmAtMs?: number;
  expectedSnoozeMinutes?: number;
};
export type SessionCommand = {
  operationId: string;
  expectedSessionId: string;
  members: SessionActionMember[];
} & (
  | { kind: 'DoneAll' }
  | { kind: 'SnoozeAll'; snoozeMinutes: number }
  | { kind: 'PostponeAll'; alarmAtMs: number }
);
export type ContentCommand = Partial<ReminderDraft> & {
  kind: 'Edit' | 'Done' | 'Reopen' | 'Delete' | 'UndoDelete' | 'Skip' | 'Purge';
  operationId: string;
  occurrenceId: string;
  expectedRevision: number;
};
export type AtmosphereSelection = 'automatic' | 'sunrise' | 'sky' | 'evening' | 'night' | 'plain';
export type AppSettings = {
  revision: number;
  trashDays: 0 | 7 | 30 | 90;
  completedDays: 0 | 30 | 90 | 180 | 365;
  routineHistoryDays: 0 | 30 | 90 | 180 | 365;
  snoozeMinutes: number;
  tomorrowMorning: number;
  tomorrowAfternoon: number;
  tomorrowEvening: number;
  sound: AlarmSound;
  vibration: boolean;
  hideAlarmTitlesWhenLocked: boolean;
  theme: 'system' | 'light' | 'dark';
  atmosphere: AtmosphereSelection;
  language: LanguagePreference;
};
export type RecurrenceDraft = {
  frequency: 'daily' | 'weekly' | 'monthlyDay' | 'monthlyOrdinal' | 'lastWeekday' | 'yearly';
  interval: number;
  weekdays?: number[];
  day?: number;
  ordinal?: number;
  weekday?: number;
  month?: number;
  count?: number;
  until?: string;
  zoneMode: 'floating' | 'pinned';
};
export type Series = {
  familyRevision?: number;
  followingInTrash?: boolean;
  id: string;
  seriesId: string;
  revision: number;
  state: 'Active' | 'Paused' | 'Archived';
  exhausted: boolean;
  template: ResolvedReminderDraft & { routineId?: string | null };
  rule: RecurrenceDraft & { anchor: string; zoneId: string | null; endExclusive: string | null };
  registered: number;
  pending: number;
  upcoming: { nominalSlot: string; eventStartMs: number; alarmAtMs: number }[];
};
export type RepeatFamily = {
  seriesId: string;
  current: Series;
  state: 'Active' | 'Paused' | 'Ended';
  unfinishedCount: number;
  upcoming: {
    segmentId: string;
    nominalSlot: string;
    eventStartMs: number;
    alarmAtMs: number;
    zoneId?: string;
    allDay?: boolean;
    mode?: 'Alarm' | 'Notification' | 'None';
    state?: 'Active' | 'Paused';
  }[];
};
export type TimeZoneOption = { id: string; label: string; region: string; offsetSeconds: number };
export type TimeConversionInput =
  | { zoneId: string; instantMs: number; local?: never }
  | { zoneId: string; local: string; instantMs?: never };
export type TimeConversion = {
  zoneId: string;
  instantMs: number;
  local: string;
  offsetSeconds: number;
  adjustment: 'none' | 'gapForward' | 'earlierFold';
};
export type PostponeTimeInput =
  | { kind: 'Relative'; referenceAtMs: number; zoneId: string; minutes: 15 | 30 | 60 | 1440 }
  | { kind: 'Tomorrow'; referenceAtMs: number; zoneId: string; minutesOfDay: number }
  | { kind: 'Custom'; referenceAtMs: number; zoneId: string; local: string };
export type SeriesRemovalCommand = {
  kind: 'TrashSeries' | 'TrashFollowing' | 'EndSeries' | 'RestoreSeries' | 'PurgeSeries';
  operationId: string;
  segmentId: string;
  expectedRevision: number;
  sourceOccurrenceId?: string;
  expectedOccurrenceRevision?: number;
};
export type SeriesCommand =
  | SeriesRemovalCommand
  | (ReminderDraft & {
      kind: 'CreateSeries';
      recurrence: RecurrenceDraft;
      operationId: string;
    })
  | (ReminderDraft & {
      kind: 'EditSeries' | 'EditFollowing';
      recurrence: RecurrenceDraft;
      operationId: string;
      segmentId: string;
      expectedRevision: number;
      nominalSlot?: string;
    })
  | {
      kind: 'PauseSeries' | 'ResumeSeries';
      operationId: string;
      segmentId: string;
      expectedRevision: number;
    };
export type ListCommand =
  | { kind: 'CreateList'; name: string; operationId: string }
  | {
      kind: 'RenameList';
      listId: string;
      name: string;
      expectedRevision: number;
      operationId: string;
    }
  | { kind: 'RemoveList'; listId: string; expectedRevision: number; operationId: string };
export type RoutineAuthoringMode = 'Shared' | 'ByWeekday';
export type RoutinePreset = 'General' | 'Exercise';
export type ExerciseTarget = {
  sets?: number;
  reps?: number;
  repsMax?: number;
  duration?: { value: number; unit: 'sec' | 'min' | 'hr' };
  eachSide?: boolean;
  weight?: { value: number; unit: 'kg' | 'lb' };
  additionalText?: string;
};
export type RoutineExercise = {
  id: string;
  name: string;
  target: string;
  exerciseTarget?: ExerciseTarget;
  notes: string;
  illustration?: string;
  customImageId?: string;
  sharedStepId?: string;
};
export type ExercisePhoto = {
  id: string;
  uri: string;
  width: number;
  height: number;
  lease?: string;
};
export type RoutineDay = { type: 'Rest' | 'Exercises'; exercises: RoutineExercise[] };
export type RoutineDraft = {
  title: string;
  minutes: number;
  mode: 'Alarm' | 'Notification' | 'None';
  listId: string | null;
  days: RoutineDay[];
  notes?: string;
  sound?: AlarmSound;
  vibration?: boolean;
  authoringMode?: RoutineAuthoringMode;
  presentationPreset?: RoutinePreset;
};
export type RoutinePlan = RoutineDraft & {
  notes: string;
  sound: AlarmSound;
  vibration: boolean;
  id: string;
  revision: number;
  state: 'Active' | 'Paused' | 'Trashed';
  startsOn: string;
  effectiveDate: string;
};
export type RoutineProgress = {
  routineId: string;
  date: string;
  revision: number;
  ended: boolean;
  endsAtMs?: number;
  completedCount: number;
  totalCount: number;
  authoringMode?: RoutineAuthoringMode;
  presentationPreset?: RoutinePreset;
  changes?: {
    id: string;
    kind: string;
    stepId: string | null;
    completed: boolean | null;
    atMs: number;
  }[];
  skipped: boolean;
  completed: boolean;
  state:
    | 'Rest'
    | 'Paused'
    | 'Upcoming'
    | 'Ready'
    | 'InProgress'
    | 'Completed'
    | 'Skipped'
    | 'NotCompleted'
    | 'PartiallyCompleted';
  steps: (RoutineExercise & { completed: boolean })[];
};
export type RoutineSession = RoutineProgress & {
  occurrenceId?: string;
  title: string;
  deleted?: boolean;
  notes: string;
  mode: 'Alarm' | 'Notification' | 'None';
  minutes: number;
  sound: AlarmSound;
  vibration: boolean;
};
export type RoutineCommand =
  | (RoutineDraft & { kind: 'CreateRoutine'; startsOn: string; operationId: string })
  | (RoutineDraft & {
      kind: 'EditRoutine';
      routineId: string;
      expectedRevision: number;
      operationId: string;
    })
  | {
      kind: 'PauseRoutine' | 'ResumeRoutine' | 'TrashRoutine' | 'RestoreRoutine' | 'PurgeRoutine';
      routineId: string;
      expectedRevision: number;
      operationId: string;
    }
  | {
      kind:
        'SetRoutineExercise' | 'CorrectRoutineExercise' | 'SkipRoutineDay' | 'UndoSkipRoutineDay';
      occurrenceId: string;
      date: string;
      expectedRevision: number;
      operationId: string;
      stepId?: string;
      completed?: boolean;
    };
export type RoutineAlarmCommand = {
  occurrenceId: string;
  date: string;
  expectedGeneration: number;
  expectedSessionId: string;
  operationId: string;
} & (
  | { kind: 'DismissRoutineAlarm'; expectedSnoozeMinutes?: never }
  | { kind: 'SnoozeRoutineAlarm'; expectedSnoozeMinutes: number }
);
export type Command =
  | CreateCommand
  | DeliveryCommand
  | ContentCommand
  | SeriesCommand
  | ListCommand
  | SessionCommand
  | RoutineCommand
  | RoutineAlarmCommand
  | (Partial<AppSettings> & { kind: 'Settings'; operationId: string; expectedRevision: number })
  | { kind: 'StopAll'; operationId: string; expectedSessionId: string };
export type CommandResult = {
  status: 'Scheduled' | 'Blocked' | 'Pending' | 'Partial' | 'Applied' | 'Rejected';
  occurrence?: Occurrence;
  segmentId?: string;
  generation?: number;
  errorCode?: string;
  occurrenceId?: string;
  date?: string;
  routine?: RoutinePlan;
  nextRoutineDate?: string;
  routineSession?: RoutineSession;
  errorField?: string;
  errorMessage?: string;
  errorMessageKey?: string;
  errorMessageArgs?: Record<string, string | number>;
  count?: number;
  added?: number;
  preserved?: number;
  blocked?: number;
  retry?: boolean;
  list?: ListRecord | null;
  memberResults?: {
    occurrenceId: string;
    generation: number;
    status: 'Scheduled' | 'Blocked' | 'Pending' | 'Superseded' | 'Missed';
    targetMs?: number;
  }[];
};
export type SchedulePreviewInput = ReminderDraft & {
  recurrence?: RecurrenceDraft;
  editingSeries?: boolean;
};
export type SchedulePreview = {
  eventStartMs: number;
  eventEndMs: number;
  dueAtMs: number;
  alarmAtMs: number;
  warnings: string[];
  upcoming: {
    nominalSlot: string;
    eventStartMs: number;
    dueAtMs: number;
    alarmAtMs: number;
    adjusted: boolean;
    zoneId: string;
  }[];
};
export type ImportPreview = {
  count: number;
  items: {
    id: string;
    title: string;
    conflict: boolean;
    futureAlert: boolean;
  }[];
  lists?: { id: string; name: string; restoredName: string; conflict: boolean }[];
};
