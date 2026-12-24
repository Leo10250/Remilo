import { t, live } from '../localization';
import type { Capabilities, ReminderDraft } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import type { Tone } from './actions';
import type { PreferencePatch } from './preferences';
import type { AtmosphereSelection } from './appearance';

export const atmosphereNames: Record<AtmosphereSelection, string> = live(() => ({
  automatic: t('m_538108742b50'),
  sunrise: t('m_9c7c53e80a4e'),
  sky: t('m_b72804afefc3'),
  evening: t('m_458c1fed5743'),
  night: t('m_4e9f8db8242b'),
  plain: t('appearance_plain'),
}));
export const preferenceGroups = [
  ['defaults', ['sound', 'vibration']],
  ['postponement', ['snoozeMinutes', 'tomorrowMorning', 'tomorrowAfternoon', 'tomorrowEvening']],
  ['appearance', ['theme', 'atmosphere']],
  ['language', ['language']],
  ['privacy', ['hideAlarmTitlesWhenLocked']],
  ['cleanup', ['trashDays', 'completedDays', 'routineHistoryDays']],
] as const;
export function preferenceRecoveryOwner(fields: (keyof PreferencePatch)[]) {
  return preferenceGroups.find(([, group]) => group.some((field) => fields.includes(field)));
}
type PermissionAccess = Pick<
  Capabilities,
  | 'exactAlarms'
  | 'notifications'
  | 'channelEnabled'
  | 'notificationChannelEnabled'
  | 'fullScreen'
  | 'routineChannelEnabled'
>;
export function notificationAccess(access?: Partial<PermissionAccess>) {
  if (access?.notifications === false) return 'blocked';
  if (access?.notifications !== true) return 'unknown';
  const channels = [
    access.channelEnabled,
    access.notificationChannelEnabled,
    access.routineChannelEnabled,
  ];
  if (channels.includes(false)) return 'limited';
  return channels.every((v) => v === true) ? 'allowed' : 'unknown';
}
export function notificationCommand(denied: boolean, runtime: boolean, access?: boolean) {
  return runtime && !denied && access === false ? 'request' : 'settings';
}

/** Assess only the access used by the selected mode. App denial supersedes channel state. */
export function alertAccessIssue(mode: ReminderDraft['mode'], access?: Partial<PermissionAccess>) {
  if (mode === 'None') return undefined;
  if (access?.notifications === false) return 'notifications';
  const alarm = mode !== 'Notification';
  if (alarm && access?.exactAlarms === false) return 'exact';
  if (access?.notifications === true) {
    if (alarm && access.channelEnabled === false) return 'alarmChannel';
    if (!alarm && access.notificationChannelEnabled === false) return 'notificationChannel';
  }
  if (
    access?.notifications !== true ||
    access.exactAlarms == null ||
    (alarm ? access.channelEnabled == null : access.notificationChannelEnabled == null)
  )
    return 'unknown';
  if (!alarm) return access.exactAlarms === false ? 'approximate' : undefined;
  if (access.fullScreen == null) return 'unknown';
  return access.fullScreen === false ? 'fullScreen' : undefined;
}

export const alertAccessCopy = {
  notifications: 'ui_notifications_app_blocked',
  exact: 'editor_alarm_access_exact',
  alarmChannel: 'editor_alarm_access_channel',
  notificationChannel: 'editor_notification_access_channel',
  approximate: 'editor_notification_access_approximate',
  fullScreen: 'editor_alarm_access_full_screen',
  unknown: 'permission_incomplete',
} as const;

export const alertAccessStatus = {
  ...alertAccessCopy,
  notifications: 'm_9b91d39d87a6',
  exact: 'm_f7c1307035cf',
  alarmChannel: 'm_1f9695c484ed',
  notificationChannel: 'm_ed79c85d64e5',
  approximate: 'm_f7c1307035cf',
  fullScreen: 'm_2c9a231165b5',
} as const;
export type PermissionSummary = {
  message: string;
  tone: Tone;
  needsAttention: boolean;
  stale: boolean;
};

/** Summarizes observed access, never alarm audibility or device reliability. */
export function permissionSummary(access?: PermissionAccess, failed = false): PermissionSummary {
  if (!access)
    return {
      message: failed ? t('m_284323d925fe') : t('m_9c3f5ca13afe'),
      tone: failed ? 'warning' : 'muted',
      needsAttention: failed,
      stale: false,
    };
  const issues: string[] = [];
  if (access.exactAlarms === false) issues.push(t('m_f7c1307035cf'));
  if (access.notifications === false) issues.push(t('m_9b91d39d87a6'));
  else {
    if (access.routineChannelEnabled === false) issues.push(t('permission_routines'));
    if (access.channelEnabled === false) issues.push(t('m_1f9695c484ed'));
    if (access.notificationChannelEnabled === false) issues.push(t('m_ed79c85d64e5'));
  }
  const unknown =
    notificationAccess(access) === 'unknown' ||
    access.exactAlarms == null ||
    access.fullScreen == null;
  const message =
    issues.length > 1
      ? t('m_a363480cd2c7', { arg0: String(issues.length) })
      : (issues[0] ??
        (access.fullScreen === false
          ? t('m_2c9a231165b5')
          : unknown
            ? t('permission_incomplete')
            : t('m_cf0a4ebe2cad')));
  return {
    message: failed
      ? t('m_69094fed8df9', { arg0: String(message[0].toLowerCase() + message.slice(1)) })
      : message,
    tone: issues.length ? 'danger' : unknown || !access.fullScreen || failed ? 'warning' : 'muted',
    needsAttention: !!issues.length || unknown || !access.fullScreen || failed,
    stale: failed,
  };
}
