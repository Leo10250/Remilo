import { keepClockTogether } from '../../domain/time-display';
import { ContainedBrowseHeader } from '../../ui/contained-agenda';
import { useChildRouteReturnFocus, useRouteFocus } from '../../ui/route-focus';
import { useTranslation } from '../../localization/react';
import { ownedMessage } from '../../localization';

import {
  RootNotice,
  CommandRecovery,
  useCapturedCommand,
  useDestinationNavigation,
} from '../../ui/navigation';
import { useTimeFormatting } from '../../ui/time-display';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { Occurrence } from '../../../modules/remilo-alarm/src/RemiloAlarm.types';
import { loadedRecords } from '../../domain/browse-projection';
import { View } from 'react-native';
import { modeLabel } from '../../domain/presentation';
import {
  creationOrigin,
  familyBackRoute,
  familyOriginParams,
  type OriginParams,
} from '../../domain/navigation';
import {
  ActionFeedback,
  ActionPair,
  TimingCard,
  Button,
  Copy,
  Disclosure,
  ConnectedGroup,
  Page,
  QueryState,
  SettingRow,
  Sheet,
  Status,
} from '../../ui/components';
import { engine, nativeAvailable } from '../../ui/native';

import { repeatLabel } from '../../ui/recurrence';
import { ReminderRow } from '../../ui/reminder-row';
import { space, typography } from '../../ui/tokens';
import { ZoneSummary } from '../../ui/schedule';
import { deviceZone } from '../../domain/time';

export default function SeriesDetails() {
  'use no memo';
  const t = useTranslation();
  const { shortTime, formatDate, shortDateTime } = useTimeFormatting();
  const params = useLocalSearchParams<OriginParams & { id: string; seriesId?: string }>();
  const { id, seriesId: requestedFamily } = params,
    origin = creationOrigin(params);
  const { focused } = useRouteFocus();
  const [expanded, setExpanded] = useState(true);
  const occurrenceTargets = useRef(new Map<string, View>());
  const detailsTrigger = useRef<View>(null);
  const openedOccurrence = useRef(false);
  const editTrigger = useRef<View>(null);
  const returnDetails = useChildRouteReturnFocus(detailsTrigger);
  const returnEdit = useChildRouteReturnFocus(editTrigger);
  const query = useQuery({
    queryKey: ['series', id],
    queryFn: () => engine().getSeries(id),
    enabled: focused && nativeAvailable,
  });
  const families = useQuery({
    queryKey: ['repeat-families'],
    queryFn: () => engine().queryRepeatFamilies(),
    enabled: focused && nativeAvailable,
  });
  const familyId = requestedFamily ?? query.data?.seriesId;
  const family = families.data?.find(
    (item) => item.seriesId === familyId || item.current.id === id,
  );
  const series = family?.current ?? query.data;
  const routineId = (series?.template as { routineId?: string } | undefined)?.routineId;
  useEffect(() => {
    if (focused && routineId) router.replace({ pathname: '/routine-edit', params: { routineId } });
  }, [focused, routineId]);
  const seriesId = family?.seriesId ?? series?.seriesId;
  const occurrences = useInfiniteQuery({
    queryKey: ['series-occurrences', seriesId],
    enabled: focused && nativeAvailable && !!seriesId,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => engine().queryReminders({ view: 'series', seriesId }, pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
  const [removal, setRemoval] = useState<{
    kind: 'EndSeries' | 'TrashSeries';
    segmentId: string;
    expectedRevision: number;
    title: string;
  } | null>(null);
  const [removed, setRemoved] = useState(false);
  const action = useCapturedCommand((job) => {
      if (job.command.kind === 'TrashSeries') setRemoved(true);
    }),
    back = useDestinationNavigation(
      origin,
      undefined,
      action.guarded,
      origin,
      familyBackRoute(params),
    );
  useEffect(() => {
    const retired = openedOccurrence.current && query.isSuccess && series === null;
    if ((removed || retired) && !action.guarded && focused) {
      openedOccurrence.current = false;
      back();
    }
  }, [removed, action.guarded, focused, back, query.isSuccess, series]);
  const state =
    family?.state ?? (series?.exhausted || series?.state === 'Archived' ? 'Ended' : series?.state);
  const items = loadedRecords(occurrences.data?.pages);
  // Only the family projection excludes completed, skipped and exceptional slots.
  const upcoming = family?.upcoming ?? [];
  const changeState = async () => {
    if (!series || action.isGuarded() || (state !== 'Paused' && state !== 'Active')) return;
    await action.execute({
      command: {
        kind: state === 'Paused' ? 'ResumeSeries' : 'PauseSeries',
        segmentId: series.id,
        expectedRevision: series.revision,
        operationId: engine().createOperationId(),
      },
      success: state === 'Paused' ? t('m_56a8e21ebc59') : t('m_aa3a336db555'),
    });
  };
  const confirmRemoval = (kind: 'EndSeries' | 'TrashSeries') => {
    if (!series || action.isGuarded()) return;
    setRemoval({
      kind,
      segmentId: series.id,
      expectedRevision: series.familyRevision ?? series.revision,
      title: series.template.title,
    });
  };
  return (
    <Page<Occurrence>
      containedControls
      contained
      title={t('m_9fcf6f51ee18')}
      onBack={back}
      scrollKey={'family:' + (seriesId ?? id)}
      scrollReady={!query.isLoading && !families.isLoading}
      header={<ContainedBrowseHeader childTitle back title={t('m_9fcf6f51ee18')} onBack={back} />}
      footer={
        <>
          <RootNotice disabled={action.guarded} />
          <CommandRecovery action={action} />
          <Sheet
            purpose="form"
            visible={!!removal}
            title={t(
              removal?.kind === 'EndSeries' ? 'series_end_question' : 'series_trash_question',
            )}
            onClose={() => setRemoval(null)}
          >
            <Copy heading>{removal?.title}</Copy>
            <Copy>
              {t(removal?.kind === 'EndSeries' ? 'series_end_help' : 'series_trash_help')}
            </Copy>
            <ActionPair primaryLast>
              <Button
                label={t('m_19766ed6ccb2')}
                variant="outlined"
                onPress={() => setRemoval(null)}
              />
              <Button
                label={t(removal?.kind === 'EndSeries' ? 'series_end' : 'm_9adcdf33dce1')}
                variant={removal?.kind === 'TrashSeries' ? 'neutral' : 'primary'}
                onPress={() => {
                  if (!removal || action.isGuarded()) return;
                  const { kind, segmentId, expectedRevision } = removal;
                  setRemoval(null);
                  void action.execute({
                    command: {
                      kind,
                      segmentId,
                      expectedRevision,
                      operationId: engine().createOperationId(),
                    },
                    success: t(kind === 'EndSeries' ? 'series_ended' : 'm_2d65f262cc64'),
                  });
                }}
              />
            </ActionPair>
          </Sheet>
        </>
      }
      virtualList={{
        data: expanded ? items : [],
        keyExtractor: (item) => item.id,
        initialNumToRender: 8,
        maxToRenderPerBatch: 8,
        windowSize: 5,
        ListHeaderComponent: (
          <View style={{ gap: space.md }}>
            <QueryState
              loading={!series && (query.isLoading || families.isLoading)}
              error={!series ? (query.error ?? families.error) : undefined}
              empty={!series}
              emptyMessage={!nativeAvailable ? t('m_f53ace288490') : t('m_7da0e3e6ac3c')}
              onRetry={() => {
                void query.refetch();
                void families.refetch();
              }}
            />
            {series && (
              <>
                <Copy heading size={typography.title}>
                  {series.template.title}
                </Copy>
                <Status
                  label={
                    state === 'Ended'
                      ? t('m_b98441d07f19')
                      : state
                        ? ownedMessage(state)
                        : t('m_92340695899b')
                  }
                  tone={state === 'Active' ? 'success' : 'muted'}
                />
                <Copy muted size={typography.supporting}>
                  {repeatLabel(series.rule)}
                </Copy>
                {state === 'Active' && upcoming[0] && (
                  <TimingCard>
                    <Copy muted>{t('repeat_next')}</Copy>
                    <Copy>
                      {formatDate(
                        upcoming[0].mode === 'None'
                          ? upcoming[0].eventStartMs
                          : upcoming[0].alarmAtMs,
                      )}
                    </Copy>
                    {!(upcoming[0].mode === 'None' && series.template.allDay) && (
                      <Copy heading size={typography.title}>
                        {keepClockTogether(
                          shortTime(
                            upcoming[0].mode === 'None'
                              ? upcoming[0].eventStartMs
                              : upcoming[0].alarmAtMs,
                          ),
                        )}
                      </Copy>
                    )}
                  </TimingCard>
                )}
                {state !== 'Active' && (
                  <Copy muted size={typography.supporting}>
                    {state === 'Paused' ? t('m_6a458b78ef8b') : t('m_16ec9a74e6b4')}{' '}
                    {t('m_521080947082')}
                  </Copy>
                )}
                <QueryState
                  loading={families.isLoading}
                  error={families.error}
                  onRetry={() => void families.refetch()}
                />
                <Disclosure title={t('repeat_details')}>
                  <ConnectedGroup>
                    <SettingRow
                      icon="schedule"
                      label={modeLabel(series.template.mode)}
                      description={keepClockTogether(
                        shortDateTime(
                          series.template.mode === 'None'
                            ? series.template.eventStartMs
                            : series.template.alarmAtMs,
                          series.rule.zoneId ?? undefined,
                        ),
                      )}
                    />
                    {series.rule.zoneId ? (
                      <ZoneSummary
                        zoneId={series.rule.zoneId}
                        atMs={series.template.eventStartMs}
                        prefix={t('m_93cc39bcfd10')}
                      />
                    ) : (
                      <SettingRow
                        intent="action"
                        label={t('m_b9fe1464783e')}
                        value={t('m_394d31d5bfb3')}
                      />
                    )}
                    <SettingRow
                      intent="action"
                      icon="repeat"
                      label={t('m_e98982c9f2ba')}
                      value={
                        series.rule.count
                          ? t('repeat_after_count', { count: series.rule.count })
                          : (series.rule.until ?? t('m_64d389ab5222'))
                      }
                    />
                    {!!series.template.listName && (
                      <SettingRow
                        intent="action"
                        icon="checklist"
                        label={t('m_6f202f54a7b2')}
                        value={series.template.listName}
                      />
                    )}
                  </ConnectedGroup>
                </Disclosure>
                {series.followingInTrash ? (
                  <Copy>{t('series_trash_locked')}</Copy>
                ) : (
                  <>
                    {series.state !== 'Archived' && (
                      <ActionPair>
                        {state !== 'Ended' && (
                          <Button
                            icon={state === 'Paused' ? 'play_arrow' : 'pause'}
                            label={state === 'Paused' ? t('m_89b7b9146715') : t('m_7c5238809996')}
                            disabled={action.guarded}
                            onPress={() => void changeState()}
                          />
                        )}

                        <Button
                          icon="edit"
                          label={t('m_9916d68ae209')}
                          variant="secondary"
                          disabled={action.guarded}
                          buttonRef={editTrigger}
                          onPress={() => {
                            if (action.isGuarded()) return;
                            returnEdit();
                            router.push({
                              pathname: '/edit',
                              params: {
                                segmentId: series.id,
                                ...familyOriginParams(
                                  params,
                                  seriesId ?? series.seriesId,
                                  series.id,
                                ),
                              },
                            });
                          }}
                        />
                      </ActionPair>
                    )}
                    <ConnectedGroup>
                      {state !== 'Ended' && (
                        <SettingRow
                          intent="action"
                          icon="repeat"
                          label={t('series_end')}
                          disabled={action.guarded}
                          onPress={() => confirmRemoval('EndSeries')}
                        />
                      )}
                      <SettingRow
                        intent="action"
                        icon="delete"
                        label={t('series_trash_all')}
                        disabled={action.guarded}
                        onPress={() => confirmRemoval('TrashSeries')}
                      />
                    </ConnectedGroup>
                  </>
                )}
                <ConnectedGroup
                  title={state === 'Paused' ? t('m_9b4aef8693f9') : t('m_2cc2a7090f66')}
                >
                  {upcoming.slice(0, 3).map((slot) => {
                    const paused = (slot.state ?? state) === 'Paused',
                      mode = slot.mode ?? series.template.mode,
                      slotZone = slot.zoneId || series.rule.zoneId;
                    return (
                      <SettingRow
                        intent="action"
                        key={slot.segmentId + ':' + slot.nominalSlot}
                        icon="event"
                        label={keepClockTogether(
                          shortDateTime(
                            mode === 'None' ? slot.eventStartMs : slot.alarmAtMs,
                            slotZone ?? undefined,
                          ),
                        )}
                        description={modeLabel(mode) + (paused ? ' · ' + t('m_e159b06187d3') : '')}
                      >
                        {slotZone && slotZone !== deviceZone() ? (
                          <ZoneSummary zoneId={slotZone} atMs={slot.eventStartMs} />
                        ) : null}
                      </SettingRow>
                    );
                  })}
                  {!upcoming.length && !families.isLoading && !families.error && (
                    <SettingRow intent="action" label={t('m_c4aba4adaad7')} />
                  )}
                </ConnectedGroup>
                {!!upcoming.length && upcoming.length < 3 && (
                  <Copy muted size={14}>
                    {t('m_de7aab2159df')}
                  </Copy>
                )}
                <Disclosure
                  title={t('p8_repeat_occurrences')}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                >
                  <Copy muted>{t('m_81478064522f')}</Copy>
                  <QueryState
                    loading={occurrences.isLoading}
                    error={!items.length ? occurrences.error : undefined}
                    empty={!items.length}
                    emptyMessage={t('m_01f414f4301a')}
                    onRetry={() => void occurrences.refetch()}
                  />
                  {occurrences.isRefetchError &&
                    !occurrences.isFetchNextPageError &&
                    items.length > 0 && (
                      <>
                        <ActionFeedback message={t('m_3d982a3fc277')} tone="warning" />
                        <Button
                          label={t('m_942087cc2d41')}
                          variant="secondary"
                          onPress={() => void occurrences.refetch()}
                        />
                      </>
                    )}
                </Disclosure>
              </>
            )}
          </View>
        ),
        renderItem: ({ item }) => (
          <View style={{ gap: 4, paddingTop: space.sm }}>
            {series && item.segmentId !== series.id && (
              <Copy muted>{t('p8_earlier_repeat_segment')}</Copy>
            )}
            <ReminderRow
              item={item}
              bodyRef={(node) => {
                if (node) occurrenceTargets.current.set(item.id, node);
                else occurrenceTargets.current.delete(item.id);
              }}
              busy={action.guarded}
              onOpen={() => {
                if (!series || action.isGuarded()) return;
                detailsTrigger.current = occurrenceTargets.current.get(item.id) ?? null;
                openedOccurrence.current = true;
                returnDetails();
                router.push({
                  pathname: '/reminder/[id]',
                  params: {
                    id: item.id,
                    ...familyOriginParams(params, seriesId ?? series.seriesId, series.id),
                  },
                });
              }}
            />
          </View>
        ),
        ListFooterComponent:
          expanded && occurrences.hasNextPage ? (
            <View style={{ paddingTop: space.sm, gap: space.sm }}>
              {occurrences.isFetchNextPageError && (
                <ActionFeedback message={t('m_7e0b4261ae6e')} tone="danger" />
              )}
              <Button
                label={t(
                  occurrences.isFetchingNextPage
                    ? 'm_964e5f88d036'
                    : occurrences.isFetchNextPageError
                      ? 'm_6c13d1198cd5'
                      : 'm_ac8991ef0101',
                )}
                disabled={occurrences.isFetchingNextPage || action.guarded}
                variant="secondary"
                onPress={() => {
                  if (!action.isGuarded()) void occurrences.fetchNextPage({ cancelRefetch: false });
                }}
              />
            </View>
          ) : null,
      }}
    />
  );
}
