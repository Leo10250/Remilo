import { errorText, t } from '../localization';
import { useLocalizedState, useTranslation } from '../localization/react';
import { useTimeFormatting, useTimeDisplay } from '../ui/time-display';
import { router, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, View } from 'react-native';
import type { CommandResult } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import type { Tone } from '../domain/actions';
import { retainedOriginParams, type OriginParams } from '../domain/navigation';
import {
  permissionSummary,
  notificationAccess,
  notificationCommand,
} from '../domain/settings-presentation';
import { TestAlarmOperation, testAlarmClock } from '../domain/test-alarm';
import {
  ActionFeedback,
  Button,
  ConnectedGroup,
  Copy,
  Disclosure,
  QueryState,
  ReadOnlyRow,
  RowSupport,
  SectionStack,
  SettingRow,
  Status,
} from '../ui/components';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { SecondaryPage } from '../ui/secondary-page';
import { engine, nativeAvailable, useCapabilities } from '../ui/native';
import { useAppearanceHold } from '../ui/theme';
import { space } from '../ui/tokens';

type Action = 'test' | 'permissions';
type Feedback = { message: string; tone: Tone };
type PermissionKind = Parameters<ReturnType<typeof engine>['openSettings']>[0];
function testFeedback(
  result: CommandResult,
  format: (value: number) => string,
  retrying: boolean,
): Feedback {
  if (result.status === 'Rejected')
    return { message: result.errorMessage ?? t('m_36ef6cf2c46c'), tone: 'danger' };
  if (result.status === 'Blocked') return { message: t('m_010a597d991e'), tone: 'warning' };
  if (result.status === 'Pending')
    return { message: t('test_alarm_pending_retry'), tone: 'warning' };
  if (
    retrying &&
    (result.occurrence?.nextAlertMs == null || result.occurrence.nextAlertMs <= Date.now())
  )
    return {
      message:
        result.occurrence?.alarmAtMs != null
          ? t('test_alarm_previous_time', { time: format(result.occurrence.alarmAtMs) })
          : t('m_031724e4ae59'),
      tone: 'muted',
    };
  return {
    message:
      result.status === 'Scheduled' &&
      result.occurrence?.nextAlertMs != null &&
      result.occurrence.nextAlertMs > Date.now()
        ? t('m_7c8a0e2eb3d3', { arg0: String(format(result.occurrence.nextAlertMs)) })
        : t('m_cd2217e1cbe2'),
    tone: result.status === 'Scheduled' ? 'success' : 'muted',
  };
}
export default function AlarmCheck() {
  'use no memo';
  const t = useTranslation();
  const display = useTimeDisplay();
  const { shortDateTime } = useTimeFormatting();
  const params = useLocalSearchParams<OriginParams>(),
    routeParams = retainedOriginParams(params),
    caps = useCapabilities();
  const confirm = useAppearanceConfirmation();
  const [feedback, setFeedback] = useLocalizedState<Partial<Record<Action, Feedback>>>({}),
    [pending, setPending] = useState<Action | null>(null);
  const [test, setTest] = useState<CommandResult>(),
    [uncertainTest, setUncertainTest] = useState(false),
    [notificationDenied, setNotificationDenied] = useState(false);
  const running = useRef(false),
    mounted = useRef(true);
  const [operation] = useState(
    () =>
      new TestAlarmOperation({
        id: () => engine().createOperationId(),
        schedule: (id) => engine().scheduleTestAlarm(id),
      }),
  );
  const busy = pending !== null,
    frozen = busy || uncertainTest;
  useAppearanceHold(pending === 'test' || uncertainTest);
  usePreventRemove(pending === 'test' || uncertainTest, () =>
    confirm(t('m_42cf9dffd1d4'), t('m_82920cc8bb89')),
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (caps.data?.notifications) setNotificationDenied(false);
  }, [caps.data?.notifications]);
  const run = async (action: Action, task: () => Promise<Feedback>) => {
    if (running.current || (operation.pending && action !== 'test')) return;
    running.current = true;
    setPending(action);
    setFeedback((old) => ({ ...old, [action]: undefined }));
    try {
      const result = await task();
      if (mounted.current) setFeedback((old) => ({ ...old, [action]: result }));
    } catch (error) {
      if (mounted.current)
        setFeedback((old) => ({
          ...old,
          [action]: { message: errorText(error, t('m_eaf8e694f3fe')), tone: 'danger' },
        }));
    } finally {
      running.current = false;
      if (mounted.current) setPending(null);
    }
  };
  const scheduleTest = () =>
    void run('test', async () => {
      try {
        const retrying = operation.pending;
        const result = await operation.run();
        if (mounted.current) {
          setTest(result);
          setUncertainTest(operation.pending);
        }
        return testFeedback(
          result,
          (at) =>
            testAlarmClock(
              at,
              display.localeTag ?? display.resolvedLanguage ?? 'en',
              display.uses24HourClock,
            ),
          retrying,
        );
      } catch {
        if (mounted.current) setUncertainTest(operation.pending);
        return { message: t('m_95c4f83972cf'), tone: 'warning' };
      }
    });
  const openPermission = (kind: PermissionKind, requestNotification = true) =>
    void run('permissions', async () => {
      if (kind === 'notifications' && requestNotification && caps.data?.notifications === false) {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
        if (result !== PermissionsAndroid.RESULTS.GRANTED) {
          if (mounted.current) setNotificationDenied(true);
          await caps.refetch();
          return { message: t('m_f357218ab66c'), tone: 'warning' };
        }
        if (mounted.current) setNotificationDenied(false);
      } else await engine().openSettings(kind);
      await caps.refetch();
      return { message: t('m_65f4158b6c7d'), tone: 'muted' };
    });
  const retryPermissions = () => {
    if (running.current || operation.pending || caps.isFetching || !nativeAvailable) return;
    void caps.refetch();
  };
  const back = () => {
    if (operation.pending) {
      confirm(t('m_42cf9dffd1d4'), t('m_82920cc8bb89'));
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/settings', params: routeParams });
  };
  const oldAccess = !!caps.data && (caps.isStale || caps.isFetching || !!caps.error);
  const permissionLabel = (enabled?: boolean, limited = false) => {
    if (!nativeAvailable) return t('m_ca1844969742');
    if (caps.isLoading) return t('m_0dfe1d63c9d8');
    if (enabled == null) return t('permission_unknown');
    const state = t(enabled ? 'm_1bb201d18835' : limited ? 'm_e5125d9f63d2' : 'm_18f2a0947f9d');
    return oldAccess ? t('permission_previous', { state }) : state;
  };
  const permission = (enabled?: boolean, limited = false) => (
    <Status
      label={permissionLabel(enabled, limited)}
      icon={oldAccess ? 'history' : enabled == null ? 'info' : undefined}
      tone={
        oldAccess || enabled == null
          ? 'muted'
          : enabled
            ? 'success'
            : limited
              ? 'warning'
              : 'danger'
      }
    />
  );
  const summary = permissionSummary(caps.data, !!caps.error);
  const notifications = notificationAccess(caps.data);
  const request =
    notificationCommand(
      notificationDenied,
      Platform.OS === 'android' && Number(Platform.Version) >= 33,
      oldAccess ? undefined : caps.data?.notifications,
    ) === 'request';
  const specialAvailable = (api: number) =>
    Platform.OS !== 'android' || Number(Platform.Version) >= api;
  return (
    <SecondaryPage title={t('m_b7902c54f3ec')} onBack={back}>
      <SectionStack>
        {!nativeAvailable && (
          <QueryState loading={false} empty emptyMessage={t('m_a5562ad3cf7a')} />
        )}
        {nativeAvailable && (
          <>
            {caps.data && !oldAccess && (
              <ActionFeedback message={summary.message} tone={summary.tone} />
            )}
            {(caps.error || (oldAccess && !caps.isFetching)) && (
              <View style={{ gap: space.sm }}>
                <ActionFeedback
                  tone="warning"
                  message={caps.error ? t('m_284323d925fe') : t('permission_outdated')}
                />
                <Button
                  label={t('m_4fbcda2801db')}
                  variant="secondary"
                  disabled={caps.isFetching || frozen}
                  onPress={retryPermissions}
                />
              </View>
            )}
            {caps.isFetching && <ActionFeedback loading message={t('m_9c3f5ca13afe')} />}
            {oldAccess && (
              <Copy muted size={14}>
                {t('permission_checked_at', { time: shortDateTime(caps.data!.observedAtMs) })}
              </Copy>
            )}
          </>
        )}
        <ConnectedGroup title={t('m_94ff0d164e2e')}>
          <View key="test" style={{ gap: space.sm }}>
            <RowSupport>
              <Copy muted size={14}>
                {t('m_cf04d66fee50')}
              </Copy>
            </RowSupport>
            <Button
              variant="secondary"
              icon="alarm"
              label={test && !uncertainTest ? t('test_another') : t('m_a16e4f038ad7')}
              accessibilityHint={t('m_cf04d66fee50')}
              disabled={frozen || !nativeAvailable}
              onPress={scheduleTest}
            />
            {(pending === 'test' || feedback.test || uncertainTest) && (
              <RowSupport>
                {(pending === 'test' || feedback.test) && (
                  <ActionFeedback
                    loading={pending === 'test'}
                    message={pending === 'test' ? t('m_617e1821a820') : feedback.test?.message}
                    tone={feedback.test?.tone}
                  />
                )}
                {uncertainTest && (
                  <Button
                    label={t('m_1a57cd6677a5')}
                    variant="secondary"
                    disabled={busy}
                    onPress={scheduleTest}
                  />
                )}
              </RowSupport>
            )}
          </View>
          {test?.occurrence && !uncertainTest && (
            <SettingRow
              intent="navigation"
              key="view-test"
              label={t('m_e3193f30edce')}
              disabled={frozen}
              onPress={() => {
                if (running.current || frozen) return;
                router.push({
                  pathname: '/reminder/[id]',
                  params: { id: test.occurrence!.id, ...routeParams },
                });
              }}
            />
          )}
        </ConnectedGroup>
        <ConnectedGroup
          title={t('m_abccc78cc93c')}
          footer={
            <>
              {(pending === 'permissions' || feedback.permissions) && (
                <ActionFeedback
                  loading={pending === 'permissions'}
                  message={
                    pending === 'permissions' ? t('m_e824800717b4') : feedback.permissions?.message
                  }
                  tone={feedback.permissions?.tone}
                />
              )}
            </>
          }
        >
          <Disclosure
            key="exact"
            autoOpen={caps.data?.exactAlarms === false}
            title={t('m_142c2ae8d0bb')}
            icon="schedule"
            status={permission(caps.data?.exactAlarms)}
          >
            <RowSupport>
              <Copy>{t('m_9ac9a33b0a76')}</Copy>
              {specialAvailable(31) && nativeAvailable ? (
                <Button
                  variant="secondary"
                  label={t('permission_exact')}
                  disabled={frozen}
                  onPress={() => openPermission('exact')}
                />
              ) : (
                <Copy muted>{t('permission_unsupported')}</Copy>
              )}
            </RowSupport>
          </Disclosure>
          <Disclosure
            key="notifications"
            autoOpen={notifications === 'blocked' || notifications === 'limited'}
            title={t('m_788011833a5a')}
            icon="notifications"
            status={permission(
              notifications === 'unknown' ? undefined : notifications === 'allowed',
              notifications === 'limited',
            )}
          >
            <RowSupport>
              <Copy muted>
                {t(
                  oldAccess
                    ? 'permission_notification_help'
                    : notifications === 'blocked'
                      ? 'ui_notifications_app_blocked'
                      : notifications === 'limited'
                        ? 'permission_partial'
                        : 'permission_notification_help',
                )}
              </Copy>
              {notifications === 'blocked' && (
                <Copy muted>{t('permission_previous_channels')}</Copy>
              )}
              {caps.data &&
                (
                  [
                    [t('m_9cbbfcb9624f'), caps.data.channelEnabled, 'alarmChannel'],
                    [
                      t('m_261078774b32'),
                      caps.data.notificationChannelEnabled,
                      'notificationChannel',
                    ],
                    [
                      t('permission_channel_routine'),
                      caps.data.routineChannelEnabled,
                      'routineChannel',
                    ],
                  ] as const
                ).map(([label, allowed, kind]) => (
                  <View key={kind} style={{ gap: space.xs }}>
                    <ReadOnlyRow compact label={label} value={permission(allowed)} />
                    {notifications === 'limited' && allowed === false && !oldAccess && (
                      <Button
                        label={t('permission_channel_settings', { channel: label })}
                        variant="secondary"
                        disabled={frozen}
                        onPress={() => openPermission(kind, false)}
                      />
                    )}
                  </View>
                ))}
              {nativeAvailable && (
                <Button
                  label={t(request ? 'permission_request' : 'm_c6885c8ebcb2')}
                  variant="secondary"
                  disabled={frozen}
                  onPress={() => openPermission('notifications', request)}
                />
              )}
            </RowSupport>
          </Disclosure>
          <Disclosure
            key="lock-screen"
            autoOpen={
              caps.data?.fullScreen === false &&
              notifications === 'allowed' &&
              caps.data.exactAlarms
            }
            title={t('m_66b41af0ba4b')}
            icon="lock"
            status={permission(caps.data?.fullScreen, true)}
          >
            <RowSupport>
              <Copy muted>
                {t(
                  caps.data?.fullScreen === false && !oldAccess
                    ? 'editor_alarm_access_full_screen'
                    : 'permission_full_help',
                )}
              </Copy>
              {specialAvailable(34) && nativeAvailable ? (
                <Button
                  variant="secondary"
                  label={t('permission_full')}
                  disabled={frozen}
                  onPress={() => openPermission('fullScreen')}
                />
              ) : (
                <Copy muted>{t('permission_unsupported')}</Copy>
              )}
            </RowSupport>
          </Disclosure>
        </ConnectedGroup>
        <ConnectedGroup title={t('alarm_troubleshooting')}>
          {(
            [
              ['alarm_help_sound', 'alarm_help_sound_body'],
              ['alarm_help_late', 'alarm_help_late_body'],
              ['alarm_help_screen', 'alarm_help_screen_body'],
            ] as const
          ).map(([question, answer]) => (
            <Disclosure key={question} title={t(question)}>
              <RowSupport>
                <Copy>{t(answer)}</Copy>
              </RowSupport>
            </Disclosure>
          ))}
        </ConnectedGroup>
      </SectionStack>
    </SecondaryPage>
  );
}
