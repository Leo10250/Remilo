import { keepClockTogether, repeatBoundaryDate } from '../../domain/time-display';
import { errorText, t, live } from '../../localization';
import { useLocalizedState, useTranslation } from '../../localization/react';
import { RootNotice, notifyTrash } from '../../ui/navigation';
import { useTimeFormatting } from '../../ui/time-display';
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type {
  ContentCommand,
  SeriesRemovalCommand,
  DeliveryCommand,
  Occurrence,
} from '../../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  recoveryPresentation,
  commandFeedback,
  repeatEditTargets,
  type RepeatEditScope,
  type Tone,
} from '../../domain/actions';

import {
  creationOrigin,
  originParams,
  reminderListRoute,
  secondaryOriginRoute,
  type OriginParams,
} from '../../domain/navigation';
import {
  modeLabel,
  canAdjustAlert,
  deliveryExplanation,
  usesApproximateNotification,
  overduePresentation,
  recordedCompletionTime,
  repeatSummary,
  stateIcon,
  stateLabel,
  stateTone,
} from '../../domain/presentation';
import { canPostponeReminder } from '../../domain/postpone';
import { PostponeHost, usePostponeController } from '../../ui/postpone-host';
import {
  TimingCard,
  ActionFeedback,
  ActionPair,
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  DelayedProgress,
  Copy,
  Icon,
  IconButton,
  QueryState,
  SettingRow,
  Sheet,
  Status,
} from '../../ui/components';

import { CommandError, engine, nativeAvailable, useCommand, useSettings } from '../../ui/native';
import { shape, space, typography } from '../../ui/tokens';
import { AdditionalDetailsSheet, hasInformation } from '../../ui/additional-details';
import { deviceZone, civilAt } from '../../domain/time';
import { ContainedText } from '../../ui/contained-style';
import { RouteSheet } from '../../ui/route-sheet';
import { useChildRouteReturnFocus } from '../../ui/route-focus';
import { useAppearanceHold, useFontScaleOverride, useTheme } from '../../ui/theme';
import { useAppearanceConfirmation } from '../../ui/confirmation';
import { PurgeConfirmation } from '../../ui/purge-confirmation';
import { TrashConfirmation, trashCommand } from '../../ui/trash-confirmation';

const activity: Record<string, string> = live(() => ({
  Purge: t('m_ddba37fd352b'),
  TimedOut: t('m_ba0c9f7afee3'),
  UndoDelete: t('m_5d561a1e3f17'),
  Delete: t('m_2d65f262cc64'),
  Reopen: t('m_53a4ae1c597a'),
  Done: t('m_22a970d2e5b1'),
  Stop: t('m_f36a51f323bf'),
  StopAll: t('m_f9435c3c51ce'),
  Snooze: t('m_88096584e4a8'),
  Postpone: t('m_fd4879b3f653'),
  Skip: t('m_9151e9a2464d'),
  Edit: t('m_7117f0807129'),
  Create: t('m_d70b9e24bca2'),
  Interrupted: t('m_a48a8f6a3fa3'),
  Failed: t('m_510ed464f04a'),
  Missed: t('m_5c12863b4f4d'),
  Notified: t('m_02e87bf90c4c'),
  PauseSeries: t('m_83e8432c0130'),
  ResumeSeries: t('m_b0bfe35718ef'),
}));
type Feedback = { message: string; tone: Tone };
export default function ReminderDetails() {
  'use no memo';
  const focused = useIsFocused();
  const t = useTranslation();
  const { formatDate, formatTime, pinnedDateTime, scheduleDateTime } = useTimeFormatting();
  const params = useLocalSearchParams<OriginParams & { id: string; action?: string }>(),
    { id, action } = params;
  const origin = useMemo(
    () =>
      creationOrigin({
        originRoot: params.originRoot,
        originView: params.originView,
        originListId: params.originListId,
        originNoList: params.originNoList,
      }),
    [params.originRoot, params.originView, params.originListId, params.originNoList],
  );
  const routeParams = useMemo(
    () => ({
      ...originParams(origin),
      originCollection: params.originCollection,
      originFamily: params.originFamily,
      originSegmentId: params.originSegmentId,
      originReminderId: params.originReminderId,
    }),
    [
      origin,
      params.originCollection,
      params.originFamily,
      params.originSegmentId,
      params.originReminderId,
    ],
  );
  const query = useQuery({
    queryKey: ['occurrence', id],
    queryFn: () => engine().getOccurrence(id),
    enabled: focused && nativeAvailable,
  });
  useEffect(() => {
    const routine = query.data?.routine;
    if (focused && routine && !query.data?.deleted)
      router.replace({
        pathname: '/routine-session',
        params: { id: routine.routineId, date: routine.date },
      });
  }, [focused, query.data]);
  const item = query.data,
    settings = useSettings(),
    command = useCommand(),
    colors = useTheme();
  const scale = useFontScaleOverride(),
    { fontScale, width } = useWindowDimensions();
  const confirm = useAppearanceConfirmation();
  const itemId = item?.id,
    segmentId = item?.segmentId;
  const series = useQuery({
    queryKey: ['series', item?.segmentId],
    queryFn: () => engine().getSeries(item!.segmentId!),
    enabled: focused && nativeAvailable && !!item?.segmentId,
  });
  const families = useQuery({
    queryKey: ['repeat-families'],
    queryFn: () => engine().queryRepeatFamilies(),
    enabled: focused && nativeAvailable && !!item?.segmentId,
  });
  const family = families.data?.find((candidate) => candidate.seriesId === series.data?.seriesId);
  const [factsOpen, setFactsOpen] = useState(false);
  const factsTrigger = useRef<View>(null);
  const editFacts = useRef(false);
  const scopeTrigger = useRef<View>(null),
    trashTrigger = useRef<View>(null),
    postponeTrigger = useRef<View>(null),
    menuTrigger = useRef<View>(null);
  const restoreEditTrigger = useChildRouteReturnFocus(scopeTrigger);
  const restoreActivityTrigger = useChildRouteReturnFocus(menuTrigger);
  const postponeAction = usePostponeController();
  const [scope, setScope] = useState<RepeatEditScope | null>(
    action === 'edit' ? 'occurrence' : null,
  );
  const [menu, setMenu] = useState(false);
  const postponeFromRoute = useRef(false);
  const [purgeItem, setPurgeItem] = useState<Occurrence | null>(null);
  const [trashItem, setTrashItem] = useState<Occurrence | null>(null);
  const [feedback, setFeedback] = useLocalizedState<Feedback | null>(null);
  const pendingOperation = useRef<{
    command: ContentCommand | DeliveryCommand | SeriesRemovalCommand;
    item: Occurrence;
    success: string;
  } | null>(null);
  const runningOperation = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const [recoveryKind, setRecoveryKind] = useState<string>();
  useAppearanceHold(command.isPending || uncertain || postponeAction.guarded);
  usePreventRemove(command.isPending || uncertain, () => {
    confirm(t('m_62b815b59b7a'), t('m_b920b015452f'));
  });
  useEffect(() => {
    if (action !== 'edit' || !itemId) return;
    if (!segmentId)
      router.replace({
        pathname: '/edit',
        params: { id: itemId, ...routeParams, originReminderId: itemId },
      });
  }, [action, itemId, segmentId, routeParams]);
  useEffect(() => {
    if (action !== 'postpone' || postponeFromRoute.current || !item || !canPostponeReminder(item))
      return;
    postponeFromRoute.current = true;
    postponeAction.controller.open(
      { kind: 'Single', occurrenceId: item.id, expectedGeneration: item.generation },
      'details',
    );
  }, [action, item, postponeAction.controller]);
  const runPending = async () => {
    const operation = pendingOperation.current;
    if (!operation || command.isPending || runningOperation.current) return;
    runningOperation.current = true;
    setRecoveryKind(operation.command.kind);
    setFeedback(null);
    try {
      const result = await command.mutateAsync(operation.command);
      pendingOperation.current = null;
      setUncertain(false);
      const next = commandFeedback(result, operation.success);
      setFeedback(operation.command.kind === 'Delete' && next.tone === 'success' ? null : next);
      if (operation.command.kind === 'Delete') {
        notifyTrash(operation.item, result);
        // Allow the confirmed-operation guard to settle before navigation.
        setDeleted(true);
      } else if (['Purge', 'TrashFollowing', 'TrashSeries'].includes(operation.command.kind)) {
        setDeleted(true);
      }
    } catch (error) {
      if (error instanceof CommandError) {
        pendingOperation.current = null;
        setUncertain(false);
      } else setUncertain(true);
      const next: Feedback = { message: errorText(error, t('m_e47c7ded09d7')), tone: 'danger' };
      setFeedback(next);
    } finally {
      runningOperation.current = false;
    }
  };
  const [deleted, setDeleted] = useState(false);
  const openedSeries = useRef(false);
  useEffect(() => {
    // Ending or trashing a series can remove the date that opened its details.
    const retired = openedSeries.current && query.isSuccess && item === null;
    if (focused && (deleted || retired) && !command.isPending && !uncertain) {
      openedSeries.current = false;
      if (router.canGoBack()) router.back();
      else router.replace(secondaryOriginRoute(routeParams));
    }
  }, [deleted, command.isPending, uncertain, routeParams, focused, query.isSuccess, item]);
  const content = async (kind: ContentCommand['kind'], captured = item) => {
    if (
      !captured ||
      command.isPending ||
      postponeAction.controller.isGuarded() ||
      pendingOperation.current
    )
      return;
    pendingOperation.current = {
      command: {
        kind,
        occurrenceId: id,
        expectedRevision: captured.revision,
        operationId: engine().createOperationId(),
      },
      item: captured,
      success: activity[kind] ?? t('m_87124f754c23'),
    };
    await runPending();
  };
  const moveToTrash = () => {
    if (command.isPending || pendingOperation.current || runningOperation.current) return;
    setMenu(false);
    if (!item) return;
    if ((item.completed || item.skipped) && (!item.segmentId || item.routine)) {
      void content('Delete');
      return;
    }
    setTrashItem({ ...item });
  };
  const delivery = async (
    kind: Exclude<DeliveryCommand['kind'], 'Postpone'>,
    alarmAtMs?: number,
  ) => {
    const captured = item;
    if (
      !captured ||
      command.isPending ||
      postponeAction.controller.isGuarded() ||
      pendingOperation.current ||
      !canAdjustAlert(captured) ||
      (kind === 'Stop' && captured.deliveryState !== 'Alerting')
    )
      return;
    if (
      kind === 'CompleteDelivery' &&
      captured.deliveryState !== 'Alerting' &&
      !(captured.mode === 'Notification' && captured.deliveryState === 'Notified')
    )
      return;
    pendingOperation.current = {
      command: {
        kind,
        occurrenceId: captured.id,
        expectedGeneration: captured.generation,
        alarmAtMs,
        ...(kind === 'Snooze' ? { expectedSnoozeMinutes: captured.quickSnoozeMinutes } : {}),
        operationId: engine().createOperationId(),
      },
      item: captured,
      success:
        kind === 'Stop' || kind === 'CompleteDelivery' ? t('m_7b359664f423') : t('m_5550d1a27260'),
    };
    await runPending();
  };
  const editTargets = scope && item?.segmentId ? repeatEditTargets(item, series.data) : null;
  const selectedTarget = scope && editTargets?.[scope];
  const openEditor = (target: { id: string } | { segmentId: string; following?: string }) => {
    setScope(null);
    restoreEditTrigger();
    router.push({
      pathname: '/edit',
      params: {
        ...target,
        ...routeParams,
        originReminderId: id,
        information: editFacts.current ? '1' : undefined,
      },
    });
  };
  const edit = (information = false) => {
    editFacts.current = information;
    setFactsOpen(false);
    if (command.isPending || uncertain) return;
    setMenu(false);
    if (item?.segmentId) setScope('occurrence');
    else openEditor({ id });
  };
  const openPostpone = () => {
    if (
      !item ||
      command.isPending ||
      pendingOperation.current ||
      postponeAction.controller.isGuarded() ||
      !canPostponeReminder(item)
    )
      return;
    postponeAction.open(
      { kind: 'Single', occurrenceId: item.id, expectedGeneration: item.generation },
      'details',
    );
  };
  const active = item && !item.deleted && !item.completed && !item.skipped;
  const adjust = item && canAdjustAlert(item),
    postponeEligible = canPostponeReminder(item),
    completion = recordedCompletionTime(item?.history);
  const explanation = item ? deliveryExplanation(item) : null;
  const overdueStatus = item ? overduePresentation(item) : null;
  const recovery = recoveryPresentation(recoveryKind);
  const effective = item
    ? item.mode === 'None'
      ? item.eventStartMs
      : active
        ? (item.nextAlertMs ?? item.agendaAtMs ?? item.alarmAtMs)
        : item.alarmAtMs
    : 0;
  const converted =
    item?.zoneId && civilAt(effective, item.zoneId) !== civilAt(effective, deviceZone());
  const unavailable = command.isPending || uncertain || postponeAction.guarded;
  return (
    <RouteSheet
      inset={72}
      title={t('m_31757bbfa17e')}
      scrollKey={'reminder:' + id}
      onClose={() =>
        router.canGoBack() ? router.back() : router.replace(secondaryOriginRoute(routeParams))
      }
      actions={
        item ? (
          <>
            {!item.deleted && (
              <>
                <IconButton
                  icon="edit"
                  label={t('reminder_edit')}
                  buttonRef={scopeTrigger}
                  disabled={unavailable}
                  onPress={() => edit()}
                />
                <IconButton
                  buttonRef={trashTrigger}
                  icon="delete"
                  label={t('m_9adcdf33dce1')}
                  disabled={unavailable}
                  onPress={moveToTrash}
                />
              </>
            )}
            <IconButton
              icon="more_vert"
              label={t('reminder_more')}
              buttonRef={menuTrigger}
              disabled={unavailable}
              onPress={() => setMenu(true)}
            />
          </>
        ) : undefined
      }
      footer={
        <>
          <RootNotice currentReminderId={id} disabled={command.isPending || uncertain} />
          {item && (active || item.completed || item.skipped || item.deleted) ? (
            <BottomActionBar>
              {active && (
                <>
                  {item.deliveryState === 'Alerting' && (
                    <Copy muted size={typography.supporting}>
                      {t('m_1ce1890d9f80')}
                    </Copy>
                  )}
                  <ActionPair primaryLast>
                    {postponeEligible && (
                      <Button
                        buttonRef={postponeTrigger}
                        label={t('postpone_action')}
                        variant="secondary"
                        disabled={unavailable || !settings.data}
                        onPress={openPostpone}
                      />
                    )}
                    <Button
                      label={t('m_62aa4b87cc52')}
                      disabled={unavailable}
                      onPress={() =>
                        void (item.deliveryState === 'Alerting'
                          ? delivery('CompleteDelivery')
                          : content('Done'))
                      }
                    />
                  </ActionPair>
                </>
              )}
              {item.deleted ? (
                <View style={{ flex: 1 }}>
                  <Button
                    icon="undo"
                    label={t('m_8451e1c4f068')}
                    disabled={command.isPending || uncertain}
                    onPress={() => void content('UndoDelete')}
                  />
                </View>
              ) : (
                (item.completed || item.skipped) && (
                  <View style={{ flex: 1 }}>
                    <Button
                      icon="undo"
                      label={item.skipped ? t('m_3d2391eae496') : t('m_a1dceb5971c8')}
                      disabled={command.isPending || uncertain}
                      onPress={() => void content('Reopen')}
                    />
                  </View>
                )
              )}
            </BottomActionBar>
          ) : undefined}
        </>
      }
    >
      <QueryState
        loading={query.isLoading && nativeAvailable && !item}
        error={!item ? query.error : undefined}
        empty={!item && !query.isLoading && !uncertain && !command.isPending}
        emptyMessage={t('m_7f00c5392527')}
        onRetry={nativeAvailable ? () => void query.refetch() : undefined}
      />
      {feedback && !uncertain && <ActionFeedback {...feedback} />}
      {uncertain && (
        <>
          <ActionFeedback message={recovery.message} tone="warning" />
          <Button
            label={recovery.retry}
            variant="secondary"
            disabled={command.isPending}
            onPress={() => void runPending()}
          />
        </>
      )}
      {command.isPending && (
        <DelayedProgress>
          <ActionFeedback loading message={t('m_290b3d0729bd')} />
        </DelayedProgress>
      )}
      {item && (
        <>
          {!settings.data && (
            <QueryState
              loading={settings.isLoading}
              error={settings.error}
              onRetry={() => void settings.refetch()}
            />
          )}
          {query.error && (
            <>
              <ActionFeedback message={t('m_d31a19e7291e')} tone="warning" />
              <Button
                label={t('m_942087cc2d41')}
                variant="secondary"
                onPress={() => void query.refetch()}
              />
            </>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            {(width >= 400 || Math.max(fontScale, scale) < 1.6) && (
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: shape.field,
                  backgroundColor: colors.soft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name={item.segmentId ? 'repeat' : 'event'} color={colors.muted} size={24} />
              </View>
            )}
            <View style={{ flex: 1, alignSelf: 'center' }}>
              <ContainedText role="detail" style={{ color: colors.ink }}>
                {item.title}
              </ContainedText>
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            {item.deleted ? (
              <Status icon="delete" label={t('m_5693d1b43930')} />
            ) : item.completed ? (
              <Status
                label={
                  completion == null
                    ? t('m_22a970d2e5b1')
                    : t('ui_reminder_completed_at', { time: scheduleDateTime(completion) })
                }
                tone="success"
              />
            ) : item.skipped ? (
              <Status icon="cancel" label={t('m_12698ce1ea5c')} />
            ) : overdueStatus ? (
              <View accessible accessibilityLabel={overdueStatus.spokenLabel}>
                <Status icon="warning" label={overdueStatus.label} tone="warning" />
              </View>
            ) : null}
            {item.deleted && (
              <>
                <Status
                  label={
                    item.skipped
                      ? t('m_6f7c81dca6fc')
                      : item.completed
                        ? completion == null
                          ? t('m_dd7ffd5a0bba')
                          : t('m_66fa7cc10b3a') + scheduleDateTime(completion)
                        : t('m_1649e237dea3')
                  }
                  tone={item.completed ? 'success' : 'muted'}
                />
                <Copy muted size={typography.supporting}>
                  {t('m_66a114557e1d')}
                </Copy>
              </>
            )}
          </View>
          <TimingCard>
            <ContainedText role="detail" style={{ color: colors.ink }}>
              {item.allDay && item.mode === 'None'
                ? formatDate(effective, item.zoneId)
                : keepClockTogether(scheduleDateTime(effective, deviceZone()))}
            </ContainedText>
            {active && (
              <Status
                icon={stateIcon(item)}
                label={
                  explanation ||
                  stateLabel(item) ||
                  (item.deliveryState === 'Scheduled' && item.nextAlertMs != null && !overdueStatus
                    ? t(
                        item.mode === 'Notification'
                          ? 'notification_registered'
                          : 'reminder_registered',
                      )
                    : modeLabel(item.mode))
                }
                tone={stateTone(item)}
              />
            )}
            {usesApproximateNotification(item) && (
              <Copy muted>{t('notification_timing_detail')}</Copy>
            )}
            {item.segmentId && <Copy muted>{repeatSummary(item) ?? t('m_544d9e42216c')}</Copy>}
            {active && item.details?.deadlineMs != null && effective > item.details.deadlineMs && (
              <Status
                icon="warning"
                tone="warning"
                label={t('deadline_risk', {
                  time: scheduleDateTime(item.details.deadlineMs, item.zoneId),
                })}
              />
            )}
            {converted && (
              <Copy muted>
                {t('details_fixed_zone', {
                  time: pinnedDateTime(effective, item.zoneId) + ' · ' + item.zoneId,
                })}
              </Copy>
            )}
            {item.deliveryState === 'Blocked' && active && (
              <Button
                icon="settings"
                label={t('m_0146bbb12bf3')}
                variant="secondary"
                disabled={command.isPending || uncertain}
                onPress={() => {
                  if (!pendingOperation.current && !runningOperation.current)
                    router.push({
                      pathname: '/alarm-check',
                      params: { ...routeParams, originReminderId: id },
                    });
                }}
              />
            )}
          </TimingCard>
          {item.segmentId && (
            <>
              <QueryState
                loading={series.isLoading}
                error={series.error}
                onRetry={() => void series.refetch()}
              />
              {series.data?.state === 'Archived' && (
                <Copy muted size={typography.supporting}>
                  {t('m_cf71ed31217a')}
                </Copy>
              )}
            </>
          )}
          <ConnectedGroup>
            {item.segmentId && (
              <SettingRow
                intent="navigation"
                key="repeat"
                icon="repeat"
                label={t('m_9fcf6f51ee18')}
                description={
                  (family?.state === 'Paused'
                    ? t('m_83e8432c0130')
                    : family?.state === 'Ended'
                      ? t('m_2cc4cc84a99e')
                      : t('m_f1f3c6717092')) +
                  (item.exception
                    ? item.deliveryState === 'Scheduled'
                      ? t('m_ef0fa85f2b02')
                      : item.deliveryState === 'Blocked'
                        ? t('m_ebd1b267b509')
                        : item.deliveryState === 'Pending'
                          ? t('m_3724a633605f')
                          : t('m_f25081ef1779')
                    : '')
                }
                disabled={command.isPending || uncertain}
                onPress={() => {
                  if (!pendingOperation.current && !runningOperation.current) {
                    openedSeries.current = true;
                    router.push({
                      pathname: '/series/[id]',
                      params: {
                        id: item.segmentId!,
                        ...(family ? { seriesId: family.seriesId } : {}),
                        ...routeParams,
                        originReminderId: id,
                      },
                    });
                  }
                }}
              />
            )}
            <SettingRow
              intent="navigation"
              icon="checklist"
              value={item.listName || t('m_eacd31d849f9')}
              label={t('m_6f202f54a7b2')}
              disabled={unavailable}
              onPress={() => {
                if (!pendingOperation.current && !runningOperation.current)
                  router.push(reminderListRoute(item.listId ?? null, id, routeParams));
              }}
            />
            {hasInformation(item) && (
              <SettingRow
                intent="navigation"
                label={t('additional_details')}
                icon="info"
                buttonRef={factsTrigger}
                disabled={unavailable}
                onPress={() => setFactsOpen(true)}
              />
            )}
          </ConnectedGroup>
          {hasInformation(item) && (
            <AdditionalDetailsSheet
              visible={factsOpen}
              onClose={() => setFactsOpen(false)}
              record={item}
              target={effective}
              returnFocusRef={factsTrigger}
              edit={item.deleted ? undefined : () => edit(true)}
              disabled={unavailable}
            />
          )}
        </>
      )}
      <Sheet
        purpose="commands"
        title={t('m_3ddd2c824c07')}
        visible={menu}
        onClose={() => setMenu(false)}
        returnFocusRef={menuTrigger}
        returnFocusWhen={() => focused && !!item && !purgeItem && !unavailable}
      >
        <ConnectedGroup>
          <SettingRow
            intent="navigation"
            icon="history"
            label={t('m_38da1505ca83')}
            disabled={command.isPending || uncertain}
            onPress={() => {
              restoreActivityTrigger();
              setMenu(false);
              router.push({
                pathname: '/activity',
                params: { id, ...routeParams, originReminderId: id },
              });
            }}
          />
          <SettingRow
            intent="navigation"
            icon="content_copy"
            label={t('m_02cdaabfca80')}
            disabled={command.isPending || uncertain}
            onPress={() => {
              setMenu(false);
              router.push({ pathname: '/edit', params: { duplicate: id, ...routeParams } });
            }}
          />
          {adjust && item?.deliveryState !== 'Alerting' && (
            <SettingRow
              intent="action"
              icon="snooze"
              label={t('m_ba743825e921', { arg0: item.quickSnoozeMinutes })}
              disabled={command.isPending || uncertain}
              onPress={() => {
                setMenu(false);
                void delivery('Snooze');
              }}
            />
          )}
          {active && item.segmentId && (
            <SettingRow
              intent="action"
              icon="block"
              label={t('m_fb6f0c89eb3c')}
              disabled={command.isPending || uncertain}
              onPress={() => {
                setMenu(false);
                void content('Skip');
              }}
            />
          )}
          {item?.deleted && (
            <SettingRow
              intent="action"
              icon="delete_forever"
              destructive
              label={t('m_280b10c89cc4')}
              description={t('m_a3e8748f021d')}
              disabled={command.isPending || uncertain}
              onPress={() => {
                if (command.isPending || pendingOperation.current || runningOperation.current)
                  return;
                setMenu(false);
                setPurgeItem({ ...item });
              }}
            />
          )}
        </ConnectedGroup>
      </Sheet>
      <TrashConfirmation
        item={trashItem}
        returnFocusRef={trashTrigger}
        returnFocusWhen={() => !unavailable}
        onCancel={() => setTrashItem(null)}
        onConfirm={(scope) => {
          if (
            !trashItem ||
            command.isPending ||
            pendingOperation.current ||
            runningOperation.current
          )
            return;
          const captured = trashItem;
          setTrashItem(null);
          pendingOperation.current = {
            command: trashCommand(captured, scope, engine().createOperationId()),
            item: captured,
            success: t('m_2d65f262cc64'),
          };
          void runPending();
        }}
      />
      <PurgeConfirmation
        items={purgeItem ? [purgeItem] : []}
        returnFocusRef={menuTrigger}
        returnFocusWhen={() => !unavailable}
        onCancel={() => setPurgeItem(null)}
        onConfirm={() => {
          if (
            !purgeItem ||
            command.isPending ||
            pendingOperation.current ||
            runningOperation.current
          )
            return;
          const captured = purgeItem;
          setPurgeItem(null);
          void content('Purge', captured);
        }}
      />
      <Sheet
        purpose="picker"
        title={t('m_4794fc66cf81')}
        visible={!!editTargets}
        returnFocusRef={scopeTrigger}
        returnFocusWhen={() => focused}
        onClose={() => setScope(null)}
        footer={
          <BottomActionBar integrated>
            <View style={{ flex: 1 }}>
              <Button
                label={t('m_464c4ffd019e')}
                disabled={unavailable || !selectedTarget || !!item?.deleted}
                onPress={() => {
                  if (focused && selectedTarget && !item?.deleted && !unavailable)
                    openEditor(selectedTarget);
                }}
              />
            </View>
          </BottomActionBar>
        }
      >
        <Copy heading>{item?.title}</Copy>
        {item && (
          <Copy muted>
            {item.mode === 'None'
              ? t('m_b7eb137d28d1') +
                (item.allDay
                  ? formatDate(item.eventStartMs, item.zoneId) + t('m_b3d544d5d55c')
                  : formatTime(item.eventStartMs, item.zoneId))
              : t('m_9feb5fc02300') +
                modeLabel(item.mode).toLowerCase() +
                ' · ' +
                formatTime(item.alarmAtMs, item.zoneId)}
          </Copy>
        )}
        <ConnectedGroup radioGroup>
          <Choice
            label={t('m_f1f3c6717092')}
            description={t('m_2e865a55dab6')}
            selected={scope === 'occurrence'}
            onPress={() => setScope('occurrence')}
          />
          {editTargets?.thisAndFollowing && (
            <Choice
              label={t('m_3374941b0ba2')}
              description={t('m_5f4c9ca214d4', {
                date: repeatBoundaryDate(editTargets.thisAndFollowing.following),
              })}
              selected={scope === 'thisAndFollowing'}
              onPress={() => setScope('thisAndFollowing')}
            />
          )}
          {editTargets?.series && (
            <Choice
              label={t('m_b76950f065f0')}
              description={t('m_9b8c73c985f1')}
              selected={scope === 'series'}
              onPress={() => setScope('series')}
            />
          )}
        </ConnectedGroup>
        {editTargets?.series && (
          <Copy muted size={typography.supporting}>
            {t('repeat_edit_retained')}
          </Copy>
        )}
        <QueryState
          loading={series.isLoading}
          error={series.error}
          onRetry={() => void series.refetch()}
        />
        {series.data?.state === 'Archived' && (
          <Copy muted size={typography.supporting}>
            {t('m_eabe16e1ec41')}
          </Copy>
        )}
      </Sheet>
      <PostponeHost
        action={postponeAction}
        destination="details"
        returnFocusRef={postponeTrigger}
        onAlarmSettings={() =>
          router.push({
            pathname: '/alarm-check',
            params: { ...routeParams, originReminderId: id },
          })
        }
      />
    </RouteSheet>
  );
}
