import { NativeModule, requireOptionalNativeModule } from 'expo';
import {
  type TimeDisplayPreferences,
  type AppSettings,
  type AlarmSound,
  type PhoneAlarmSound,
  type Capabilities,
  type Command,
  type CommandResult,
  type ImportPreview,
  type Occurrence,
  type ReminderDraft,
  type ReminderFilter,
  type HistoryTarget,
  type ReminderPage,
  type RemiloAlarmModuleEvents,
  type SchedulePreview,
  type RecurrenceDraft,
  type Series,
  type RepeatFamily,
  type TimeZoneOption,
  type TimeConversion,
  type TimeConversionInput,
  type ListRecord,
  type SoundPreviewSnapshot,
  type ResolvedReminderDraft,
} from './RemiloAlarm.types';

export type BackupSaveStatus =
  | 'saved'
  | 'cancelled'
  | 'expiredAfterPicker'
  | 'saveUnavailable'
  | 'providerUnavailable'
  | 'writeFailed'
  | 'closeFailed'
  | 'saveInterrupted';

declare class RemiloAlarmModule extends NativeModule<RemiloAlarmModuleEvents> {
  createOperationId(): string;
  takeQuickAdd(): boolean;
  chooseExercisePhoto(request: string): Promise<import('./RemiloAlarm.types').ExercisePhoto | null>;
  getExerciseImage(
    id: string,
    lease: string | null,
  ): Promise<import('./RemiloAlarm.types').ExercisePhoto | null>;
  releaseExerciseImage(lease: string): Promise<boolean>;
  prepareBackupExport(): Promise<{ uri: string; imageCount: number; bytes: number }>;
  saveBackupCopy(uri: string, bytes: number): Promise<BackupSaveStatus>;
  wasBackupSaveInterrupted(): Promise<boolean>;
  prepareBackupImport(uri: string): Promise<ImportPreview & { handle: string; imageCount: number }>;
  applyPreparedImport(handle: string, copies: string[], operation: string): Promise<CommandResult>;
  releasePreparedImport(handle: string): Promise<boolean>;
  getWidgetSupport(): Promise<{ pinSupported: boolean; instanceCount: number }>;
  openWidgetSetup(routineId: string | null): Promise<{ opened: boolean }>;
  getTimeDisplayPreferences(): Promise<TimeDisplayPreferences>;
  getCapabilities(): Promise<Capabilities>;
  queryReminders(filter: ReminderFilter, cursor: string | null): Promise<ReminderPage>;
  getOccurrence(id: string): Promise<Occurrence | null>;
  previewSchedule(
    draft: ReminderDraft & { recurrence?: RecurrenceDraft },
  ): Promise<SchedulePreview>;
  querySeries(): Promise<Series[]>;
  queryRoutines(): Promise<import('./RemiloAlarm.types').RoutinePlan[]>;
  previewRoutine(
    input: import('./RemiloAlarm.types').RoutineDraft & { startsOn: string; routineId?: string },
  ): Promise<{
    nextDate: string | null;
    nextAlertMs: number | null;
    today: string;
    effectiveDate: string;
  }>;
  getRoutineSession(
    id: string,
    date: string | null,
  ): Promise<import('./RemiloAlarm.types').RoutineSession | null>;
  queryRoutineHistory(
    id: string,
    cursor: string | null,
  ): Promise<{
    items: import('./RemiloAlarm.types').RoutineSession[];
    total: number;
    nextCursor: string | null;
  }>;
  queryRepeatFamilies(): Promise<RepeatFamily[]>;
  getTimeZones(atMs: number): Promise<TimeZoneOption[]>;
  convertTime(input: TimeConversionInput): Promise<TimeConversion>;
  resolvePostponeTime(
    input: import('./RemiloAlarm.types').PostponeTimeInput,
  ): Promise<TimeConversion>;
  getSeries(id: string): Promise<Series | null>;
  getSeriesDraft(
    id: string,
    nominal: string,
  ): Promise<{ template: ResolvedReminderDraft; remainingCount: number | null }>;
  applyCommand(command: Command): Promise<CommandResult>;
  historyTargets(filter: ReminderFilter): Promise<HistoryTarget[]>;
  applyHistoryBatch(id: string, commands: Command[]): Promise<CommandResult[]>;
  scheduleTestAlarm(operationId: string): Promise<CommandResult>;
  getSettings(): Promise<AppSettings>;
  getLists(): Promise<ListRecord[]>;
  queryLists(): Promise<ListRecord[]>;
  getDiagnostics(): Promise<Record<string, unknown>>;
  getPhoneAlarmSounds(): Promise<PhoneAlarmSound[] | null>;
  previewSound(sound: AlarmSound, requestId: string): Promise<SoundPreviewSnapshot>;
  stopSoundPreview(requestId: string): Promise<SoundPreviewSnapshot | null>;
  getSoundPreview(): Promise<SoundPreviewSnapshot | null>;
  exportBackup(): Promise<string>;
  previewImport(json: string): Promise<ImportPreview>;
  importBackup(json: string, copyIds: string[], operationId: string): Promise<CommandResult>;
  reconcile(): Promise<void>;
  openSettings(
    kind:
      | 'exact'
      | 'notifications'
      | 'fullScreen'
      | 'alarmChannel'
      | 'notificationChannel'
      | 'routineChannel',
  ): Promise<void>;
}

export default requireOptionalNativeModule<RemiloAlarmModule>('RemiloAlarm');
