import { describe, expect, it } from 'vitest';
import {
  alertAccessIssue,
  notificationAccess,
  notificationCommand,
  permissionSummary,
  preferenceRecoveryOwner,
  systemSoundChoices,
} from './settings-presentation';

describe('system alarm sounds', () => {
  const a = { id: 'android:aaaaaaaaaaaa', title: 'Platinum' } as const;
  const b = { id: 'android:bbbbbbbbbbbb', title: 'Platinum' } as const;
  const other = { id: 'android:cccccccccccc', title: 'Morning' } as const;
  it('keeps equal titles distinct across reordering and preserves unique system names', () => {
    const expected = [other, { ...a, title: 'Platinum (1)' }, { ...b, title: 'Platinum (2)' }];
    expect(systemSoundChoices([other, b, a], 'en')).toEqual(expected);
    expect(systemSoundChoices([other, a, b], 'en')).toEqual(expected);
    expect(systemSoundChoices([a, b], 'zh-Hans')).toEqual([
      { ...a, title: 'Platinum（1）' },
      { ...b, title: 'Platinum（2）' },
    ]);
  });
  it('reserves existing numbered titles for the original sounds', () => {
    const named = { ...other, title: 'Platinum (1)' };
    expect(systemSoundChoices([a, b, named], 'en')).toEqual([
      { ...a, title: 'Platinum (2)' },
      { ...b, title: 'Platinum (3)' },
      named,
    ]);
  });
  it('keeps the localized system default distinct even when a provider uses its name', () => {
    const numbered = { ...other, title: 'System default (1)' };
    expect(systemSoundChoices([{ ...a, title: 'System default' }, numbered], 'en')).toEqual([
      { ...a, title: 'System default (2)' },
      numbered,
    ]);
    expect(systemSoundChoices([{ ...b, title: '系统默认' }], 'zh-Hans')).toEqual([
      { ...b, title: '系统默认（1）' },
    ]);
  });
});

const allowed = {
  exactAlarms: true,
  notifications: true,
  channelEnabled: true,
  routineChannelEnabled: true,
  notificationChannelEnabled: true,
  fullScreen: true,
};
describe('observed permission summaries', () => {
  it('does not claim working alarms from allowed permissions', () => {
    expect(permissionSummary(allowed)).toEqual({
      message: 'Permissions allowed',
      tone: 'muted',
      needsAttention: false,
      stale: false,
    });
  });
  it('separates reminder-channel blocking from alarms and full-screen presentation', () => {
    expect(permissionSummary({ ...allowed, notificationChannelEnabled: false }).message).toBe(
      'Reminder notifications are off',
    );
    expect(permissionSummary({ ...allowed, fullScreen: false })).toMatchObject({
      message: 'Lock-screen display limited',
      tone: 'warning',
    });
    expect(
      permissionSummary({ ...allowed, channelEnabled: false, fullScreen: false }),
    ).toMatchObject({ message: 'Alarm notifications are off', tone: 'danger' });
  });
  it('does not count channel failures twice when app notifications are off', () => {
    expect(
      permissionSummary({
        ...allowed,
        notifications: false,
        channelEnabled: false,
        notificationChannelEnabled: false,
      }).message,
    ).toBe('Notifications are turned off');
    expect(
      permissionSummary({ ...allowed, notifications: false, exactAlarms: false }).message,
    ).toBe('2 alert settings need attention');
  });
  it('never makes a failed or missing observation look current and allowed', () => {
    expect(permissionSummary(undefined)).toMatchObject({
      message: 'Checking permissions…',
      tone: 'muted',
    });
    expect(permissionSummary(undefined, true)).toMatchObject({
      message: 'Could not check permissions',
      tone: 'warning',
      needsAttention: true,
    });
    expect(permissionSummary(allowed, true)).toMatchObject({
      message: 'Previously: permissions allowed',
      stale: true,
      needsAttention: true,
    });
    expect(permissionSummary({ ...allowed, exactAlarms: false }, true)).toMatchObject({
      message: 'Previously: on-time alarms need access',
      tone: 'danger',
      stale: true,
    });
  });
  it('keeps recovery attached to one overview group for jobs spanning child surfaces', () => {
    expect(preferenceRecoveryOwner(['atmosphere', 'snoozeMinutes'])?.[0]).toBe('postponement');
    expect(preferenceRecoveryOwner(['theme', 'sound'])?.[0]).toBe('defaults');
    expect(preferenceRecoveryOwner(['tomorrowEvening'])?.[0]).toBe('postponement');
    expect(preferenceRecoveryOwner([])).toBeUndefined();
  });
});

it('offers recovery only for access relevant to the selected reminder mode', () => {
  expect(alertAccessIssue('None', { ...allowed, notifications: false })).toBeUndefined();
  expect(alertAccessIssue('Alarm', { ...allowed, notifications: false, exactAlarms: false })).toBe(
    'notifications',
  );
  expect(alertAccessIssue('Alarm', { ...allowed, exactAlarms: false })).toBe('exact');
  expect(alertAccessIssue('Notification', { ...allowed, exactAlarms: false })).toBe('approximate');
  expect(alertAccessIssue('Notification', { ...allowed, notificationChannelEnabled: false })).toBe(
    'notificationChannel',
  );
  expect(alertAccessIssue('Alarm', { ...allowed, channelEnabled: false })).toBe('alarmChannel');
  expect(alertAccessIssue('Alarm', { ...allowed, fullScreen: false })).toBe('fullScreen');
  expect(alertAccessIssue('Notification', { ...allowed, fullScreen: false })).toBeUndefined();
  expect(alertAccessIssue('Alarm', { ...allowed, routineChannelEnabled: false })).toBeUndefined();
  expect(alertAccessIssue('Alarm', { ...allowed, channelEnabled: undefined })).toBe('unknown');
  expect(alertAccessIssue('Notification')).toBe('unknown');
});

it('reports missing observations separately and honors the notification master switch', () => {
  expect(notificationAccess()).toBe('unknown');
  expect(notificationAccess(allowed)).toBe('allowed');
  expect(notificationAccess({ ...allowed, notifications: false })).toBe('blocked');
  expect(notificationAccess({ ...allowed, routineChannelEnabled: false })).toBe('limited');
  const missing = { ...allowed, routineChannelEnabled: undefined };
  expect(notificationAccess(missing)).toBe('unknown');
  expect(permissionSummary(missing).needsAttention).toBe(true);
  expect(notificationCommand(false, true, false)).toBe('request');
  expect(notificationCommand(true, true, false)).toBe('settings');
  expect(notificationCommand(false, false, false)).toBe('settings');
  expect(notificationCommand(false, true, undefined)).toBe('settings');
});
