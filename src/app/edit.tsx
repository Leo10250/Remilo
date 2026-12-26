import { useChildRouteReturnFocus, useRouteFocus } from '../ui/route-focus';
import { errorText, t as currentText, t } from '../localization';
import { useLocalizedState, useTranslation } from '../localization/react';
import { useTimeFormatting, useTimeDisplay } from '../ui/time-display';
import { editorSourceKey } from '../domain/query-refresh';
import { useQuery } from '@tanstack/react-query';
import { usePreventRemove } from 'expo-router/react-navigation';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Keyboard, TextInput, View, useWindowDimensions } from 'react-native';
import type {
  Command,
  CommandResult,
  RecurrenceDraft,
  Series,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  changeDraftAllDay,
  changeDraftZone,
  chooseConflict,
  editorDraft,
  editorPreviewPayload,
  editorSavePayload,
  moveDraftAlert,
  moveDraftEvent,
  reviewedTimedSnapshot,
  reviewChoicesComplete,
  reviewEditorDraft,
  type DraftConflict,
  type EditorDraft,
  type EditorState,
  type TimedDraftSnapshot,
} from '../domain/editor-draft';
import { saveFeedback, type SaveContext } from '../domain/save-feedback';
import {
  alertAccessCopy,
  alertAccessIssue,
  alertAccessStatus,
} from '../domain/settings-presentation';

import { cleanRepeat, repeatLabel } from '../domain/repeat';
import {
  creationOrigin,
  retainedOriginParams,
  secondaryOriginRoute,
  type OriginParams,
} from '../domain/navigation';
import { modeLabel } from '../domain/presentation';
import { deviceZone } from '../domain/time';
import { keepClockTogether } from '../domain/time-display';
import {
  ActionFeedback,
  ActionPair,
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  SettingRow,
  Disclosure,
  Field,
  Group,
  QueryState,
  RowSupport,
  Sheet,
  Status,
  Toggle,
} from '../ui/components';
import { ComposerAlertModes } from '../ui/alert-mode-selector';
import { DateTimeFields } from '../ui/date-time-fields';
import { notify } from '../ui/feedback';
import {
  CommandError,
  engine,
  nativeAvailable,
  useCommand,
  useSettings,
  useCapabilities,
} from '../ui/native';
import { RepeatForm } from '../ui/recurrence';
import { useAppearanceHold, useFontScaleOverride } from '../ui/theme';
import { TimeZoneField } from '../ui/time-zone';
import { ListPicker, RootNotice, returnToOrigin } from '../ui/navigation';
import { SoundPicker } from '../ui/sound-picker';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { space } from '../ui/tokens';
import { AdditionalDetailsSheet, hasInformation } from '../ui/additional-details';
import { RouteSheet, useSheetDispatch } from '../ui/route-sheet';

type Seed = {
  state: EditorState;
  revision?: number;
  series?: Series;
  routineId?: string;
  repeating?: boolean;
};
async function readSeed(id?: string, segmentId?: string, following?: string): Promise<Seed> {
  let draft: EditorDraft,
    recurrence: RecurrenceDraft | undefined,
    revision: number | undefined,
    series: Series | undefined,
    routineId: string | undefined,
    repeating: boolean | undefined;
  if (segmentId) {
    series = (await engine().getSeries(segmentId)) ?? undefined;
    if (!series) throw new Error(t('m_c32e5d8380a5'));
    routineId = (series.template as { routineId?: string }).routineId;
    const source = following ? await engine().getSeriesDraft(segmentId, following) : undefined;
    draft = editorDraft(source?.template ?? series.template);
    recurrence = cleanRepeat({
      ...series.rule,
      zoneMode: series.rule.zoneId ? 'pinned' : 'floating',
      count: following ? (source?.remainingCount ?? undefined) : (series.rule.count ?? undefined),
      until: series.rule.until ?? undefined,
    });
    if (recurrence.zoneMode === 'floating')
      draft = (await changeDraftZone(draft, deviceZone(), (input) => engine().convertTime(input)))
        .draft;
  } else if (id) {
    const record = await engine().getOccurrence(id);
    if (!record) throw new Error(t('m_7f00c5392527'));
    routineId = record.routine?.routineId;
    repeating = !!record.segmentId;
    draft = editorDraft(record);
    revision = record.revision;
  } else draft = editorDraft();
  return { state: { draft, recurrence }, revision, series, routineId, repeating };
}
export default function Editor() {
  const params = useLocalSearchParams<
    OriginParams & { routine?: string; routineId?: string; copyRoutine?: string }
  >();
  if (
    params.routine !== undefined ||
    params.routineId !== undefined ||
    params.copyRoutine !== undefined
  )
    return <Redirect href={{ pathname: '/routine-edit', params }} />;
  return <ReminderEditor />;
}
function ReminderEditor() {
  'use no memo';
  const t = useTranslation();
  const params = useLocalSearchParams<
    OriginParams & {
      id?: string;
      duplicate?: string;
      segmentId?: string;
      following?: string;
    }
  >();
  const id = params.id ?? params.duplicate;
  const editing = !!id || !!params.segmentId;
  const duplicate = !!params.duplicate;
  const { focused } = useRouteFocus();
  const mount = useId();
  const source = useQuery({
    queryKey: editorSourceKey(
      mount,
      'editor-source',
      params.id,
      params.duplicate,
      params.segmentId,
      params.following,
    ),
    gcTime: 0,
    enabled: focused && nativeAvailable && editing,
    queryFn: () => readSeed(id, params.segmentId, params.following),
  });
  const close = () =>
    router.canGoBack()
      ? router.back()
      : router.replace(secondaryOriginRoute(retainedOriginParams(params)));
  if (source.data?.routineId)
    return (
      <Redirect
        href={{
          pathname: '/routine-edit',
          params: {
            ...retainedOriginParams(params),
            ...(duplicate
              ? { copyRoutine: source.data.routineId }
              : { routineId: source.data.routineId }),
          },
        }}
      />
    );
  if (!nativeAvailable)
    return (
      <RouteSheet title={t('m_31757bbfa17e')} onClose={close}>
        <Copy>{t('m_00b26ac6b4a0')}</Copy>
      </RouteSheet>
    );
  if (editing && !source.data)
    return (
      <RouteSheet title={t('m_1f1353b055df')} onClose={close}>
        <QueryState
          loading={source.isLoading}
          error={source.error}
          empty={false}
          onRetry={() => void source.refetch()}
        />
      </RouteSheet>
    );
  const origin = creationOrigin(params);
  const seed = source.data ?? {
    state: {
      draft: editorDraft({
        title: '',
        listId: origin.kind === 'list' ? origin.listId : null,
      }),
    },
  };
  return (
    <EditorForm
      key={JSON.stringify([params.id, params.duplicate, params.segmentId, params.following])}
      seed={seed}
      id={params.id}
      duplicate={duplicate}
      following={params.following}
      originParams={retainedOriginParams(params)}
    />
  );
}
type Review = {
  latest: Seed;
  merged: EditorState;
  conflicts: DraftConflict[];
  choices: Partial<Record<DraftConflict['key'], 'yours' | 'latest'>>;
};
function EditorForm({
  seed,
  id,
  duplicate,
  following,
  originParams,
}: {
  seed: Seed;
  id?: string;
  duplicate: boolean;
  following?: string;
  originParams: OriginParams;
}) {
  'use no memo';
  const t = useTranslation();
  const { formatTime, scheduleDateTime, formatDate } = useTimeFormatting();
  const { focused } = useRouteFocus();
  const settings = useSettings(),
    command = useCommand(),
    dispatch = useSheetDispatch();
  const confirm = useAppearanceConfirmation();
  useAppearanceHold(true);
  const [origin] = useState(() => creationOrigin(originParams));
  const lists = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().getLists(),
    enabled: focused && nativeAvailable,
  });
  const [state, setState] = useState<EditorState>(() => ({
    ...seed.state,
    draft: {
      ...seed.state.draft,
      title: duplicate
        ? seed.state.draft.title.slice(0, 193) + t('m_d75612450689')
        : seed.state.draft.title,
    },
  }));
  const { draft, recurrence } = state,
    zone = draft.zoneId ?? deviceZone();
  const [baseline, setBaseline] = useState(state);
  const [loadedRevision, setLoadedRevision] = useState(seed.revision),
    [loadedSeries, setLoadedSeries] = useState(seed.series);
  const [followingScope, setFollowingScope] = useState(following),
    [saveAsNew, setSaveAsNew] = useState(false);
  const [message, setMessage] = useLocalizedState(''),
    [fieldError, setFieldError] = useState<string | undefined>(),
    [zoneWarning, setZoneWarning] = useState('');
  const pendingSave = useRef<Command | null>(null);
  const savedContext = useRef<SaveContext>(null);
  const savedNotified = useRef(false);
  const caps = useCapabilities(draft.mode !== 'None'),
    timeDisplay = useTimeDisplay();
  const { shortDateTime } = useTimeFormatting();
  const timingWork = useRef(false);
  const [updatingTiming, setUpdatingTiming] = useState(false);
  const timedSnapshot = useRef<TimedDraftSnapshot | null>(null);
  const titleInput = useRef<TextInput>(null);
  const focusRejectedTitle = useRef(false);
  const factsTrigger = useRef<View>(null);
  const { information } = useLocalSearchParams<{ information?: string }>();
  const [factsOpen, setFactsOpen] = useState(information === '1');
  const invalidInterval =
    draft.details?.startMs != null &&
    draft.details.endMs != null &&
    draft.details.endMs <= draft.details.startMs;
  const routineTrigger = useRef<View>(null);
  const restoreRoutineTrigger = useChildRouteReturnFocus(routineTrigger);
  const alarmCheckTrigger = useRef<View>(null);
  const alertModeTrigger = useRef<View>(null);
  const restoreAlarmCheckTrigger = useChildRouteReturnFocus(alarmCheckTrigger, alertModeTrigger);
  const openingAlarmCheck = useRef(false);
  useEffect(() => {
    if (focused) openingAlarmCheck.current = false;
  }, [focused]);
  const [initialTitleFocus] = useState(
    () => !id && !seed.series && !duplicate && !seed.state.draft.title.trim(),
  );
  const finishEditing = useCallback(() => {
    titleInput.current?.blur();

    Keyboard.dismiss();
  }, []);
  const [retrySave, setRetrySave] = useState(false),
    [saved, setSaved] = useState<CommandResult | null>(null);
  const [preparing, setPreparing] = useState(false),
    [reviewLoading, setReviewLoading] = useState(false);
  const [review, setReview] = useState<Review | null>(null),
    [reviewOpen, setReviewOpen] = useState(false),
    [scopeChanged, setScopeChanged] = useState(false);
  const editingId = saveAsNew ? undefined : id;
  const editingSeries = saveAsNew ? undefined : loadedSeries;
  const creation = !editingId && !editingSeries;
  const dirty = saveAsNew || JSON.stringify(state) !== JSON.stringify(baseline);
  const submitting = useRef(false);
  const pickerWork = useRef(false);
  const [resolvingPicker, setResolvingPicker] = useState(false);
  const trackPickerWork = (resolving: boolean) => {
    pickerWork.current = resolving;
    setResolvingPicker(resolving);
  };
  const { width, fontScale } = useWindowDimensions();
  const footerStacked =
    width - space.gutter * 2 < 320 * Math.max(fontScale, useFontScaleOverride());
  const busy = preparing || command.isPending || reviewLoading;
  const resolvingTime = updatingTiming || resolvingPicker;
  const confirmPending = useAppearanceConfirmation(!saved && (busy || retrySave || resolvingTime));
  usePreventRemove(
    !saved && (dirty || retrySave || preparing || command.isPending || resolvingTime),
    ({ data }) => {
      if (retrySave || pendingSave.current || command.isPending) {
        confirmPending(t('m_31442c166f10'), t('m_341b6b4fb929'));
        return;
      }
      if (preparing || timingWork.current || pickerWork.current) {
        confirmPending(t('m_d8eb10e04288'), t('m_27b05dc65c32'));
        return;
      }
      confirm(t('m_85bcf41666a5'), t('m_2a6bb39d73ff'), [
        { text: t('m_e76fd2add010'), style: 'cancel' },
        {
          text: t('m_eb1a70e39274'),
          style: 'destructive',
          onPress: () => {
            finishEditing();
            dispatch(data.action);
          },
        },
      ]);
    },
  );
  useEffect(() => {
    if (!saved) return;
    if (savedNotified.current) return;
    savedNotified.current = true;
    const feedback = saveFeedback(
      savedContext.current!,
      saved,
      { access: caps.data, failed: !!caps.error, checking: caps.isFetching },
      Date.now(),
      timeDisplay,
    );
    notify({
      message: feedback.message,
      tone: feedback.tone === 'accent' ? 'muted' : feedback.tone,
      persistent: feedback.persistent,
      action: {
        label:
          feedback.review === 'access'
            ? currentText('m_5ddb6f051115')
            : feedback.review === 'schedule'
              ? currentText('m_98c00356c056')
              : feedback.review === 'reminder'
                ? currentText('m_5ded6845709d')
                : currentText('m_dcc839a4015c'),
        occurrenceId: saved.occurrence?.id,
        segmentId: saved.segmentId,
        origin: originParams,
        ...(feedback.review === 'access'
          ? {
              alarmCheck: {
                ...originParams,
                ...(saved.occurrence ? { originReminderId: saved.occurrence.id } : {}),
              },
            }
          : {}),
      },
    });
    finishEditing();
    if (router.canGoBack()) router.back();
    else if (creation) returnToOrigin(origin);
    else if (
      originParams.originReminderId ||
      originParams.originFamily ||
      originParams.originCollection
    )
      router.replace(secondaryOriginRoute(originParams));
    else if (saved.segmentId)
      router.replace({ pathname: '/series/[id]', params: { id: saved.segmentId } });
    else if (saved.occurrence)
      router.replace({ pathname: '/reminder/[id]', params: { id: saved.occurrence.id } });
    else router.replace('/');
  }, [
    saved,
    creation,
    origin,
    originParams,
    finishEditing,
    caps.data,
    caps.error,
    caps.isFetching,
    timeDisplay,
    t,
  ]);
  const patch = (value: Partial<EditorDraft>) => {
    if (
      !pendingSave.current &&
      ((!timingWork.current && !pickerWork.current) || 'title' in value || 'notes' in value)
    )
      setState((current) => ({ ...current, draft: { ...current.draft, ...value } }));
  };
  const updateTiming = async (
    resolve: () => Promise<{ draft: EditorDraft; warnings: string[] }>,
    field: string,
    nextRepeat?: { value?: RecurrenceDraft },
  ) => {
    if (pendingSave.current || timingWork.current || pickerWork.current || busy || review)
      throw new Error(t('m_3f7c29473312'));
    timingWork.current = true;
    // Local clock conversions must guard Save without freezing or refocusing the form.
    setUpdatingTiming(true);
    setMessage('');
    setFieldError(undefined);
    setZoneWarning('');
    try {
      const changed = await resolve();
      setState((current) => ({
        draft: { ...changed.draft, title: current.draft.title, notes: current.draft.notes },
        recurrence: nextRepeat ? nextRepeat.value : current.recurrence,
      }));
      setZoneWarning(changed.warnings.join(' '));
    } catch (error) {
      setMessage(errorText(error, t('m_9e4765aa42db')));
      setFieldError(field);
      throw error;
    } finally {
      timingWork.current = false;
      setUpdatingTiming(false);
    }
  };
  const moveEvent = (value: number) => {
    return updateTiming(
      () => moveDraftEvent(draft, value, (input) => engine().convertTime(input)),
      'eventStartMs',
    ).catch(() => {});
  };
  const moveAlert = (value: number) => {
    return updateTiming(
      () => moveDraftAlert(draft, value, (input) => engine().convertTime(input)),
      'alarmAtMs',
    ).catch(() => {});
  };
  const changeZone = (nextZone: string, nextRepeat: RecurrenceDraft | undefined) =>
    updateTiming(
      () => changeDraftZone(draft, nextZone, (input) => engine().convertTime(input)),
      'zoneId',
      { value: nextRepeat },
    );
  const changeAllDay = (allDay: boolean) => {
    void updateTiming(async () => {
      const changed = await changeDraftAllDay(draft, allDay, timedSnapshot.current, (input) =>
        engine().convertTime(input),
      );
      timedSnapshot.current = changed.snapshot;
      return changed;
    }, 'allDay').catch(() => {});
  };
  const applyRepeat = async (next?: RecurrenceDraft, nextZone?: string) => {
    if (pendingSave.current || timingWork.current || pickerWork.current || review) return;
    if (nextZone && nextZone !== zone) await changeZone(nextZone, next);
    else setState((current) => ({ ...current, recurrence: next }));
  };
  const payload = editorSavePayload(state, editingId || editingSeries ? baseline : undefined);
  const previewPayload = editorPreviewPayload(state);
  const preview = useQuery({
    queryKey: ['schedule-preview', previewPayload],
    queryFn: () => engine().previewSchedule(previewPayload),
    enabled: focused && nativeAvailable && !busy,
  });
  const loadReview = async () => {
    setReviewLoading(true);
    setMessage('');
    try {
      const latest = await readSeed(editingId, editingSeries?.id, followingScope);
      if (latest.series?.state === 'Archived') {
        setScopeChanged(true);
        setReview(null);
        return;
      }
      const result = reviewEditorDraft(baseline, state, latest.state);
      setReview({ latest, ...result, choices: {} });
      setReviewOpen(true);
    } catch (error) {
      // A following boundary can be retired by a concurrent series edit.
      if (editingSeries) {
        const current = await engine()
          .getSeries(editingSeries.id)
          .catch(() => null);
        if (current?.state === 'Archived') {
          setScopeChanged(true);
          setReview(null);
          return;
        }
      }
      setMessage(errorText(error, t('m_161bd3c92d03')));
    } finally {
      setReviewLoading(false);
    }
  };
  const applyReview = (reload = false) => {
    if (!review || (!reload && !reviewChoicesComplete(review.conflicts, review.choices))) return;
    const next = reload
      ? review.latest.state
      : review.conflicts.reduce(
          (value, conflict) => chooseConflict(value, conflict, review.choices[conflict.key]!),
          review.merged,
        );
    timedSnapshot.current = reviewedTimedSnapshot(timedSnapshot.current, state, next, reload);
    setBaseline(review.latest.state);
    setState(next);
    setLoadedRevision(review.latest.revision);
    setLoadedSeries(review.latest.series);
    setReview(null);
    setReviewOpen(false);
    setMessage('');
    setFieldError(undefined);
    command.reset();
  };
  const reloadCurrent = async () => {
    setReviewLoading(true);
    setMessage('');
    try {
      const family = (await engine().queryRepeatFamilies()).find(
        (item) => item.seriesId === loadedSeries?.seriesId,
      );
      if (!family) throw new Error(t('m_2c5f96cdbb2a'));
      const latest = await readSeed(undefined, family.current.id);
      timedSnapshot.current = null;
      setBaseline(latest.state);
      setState(latest.state);
      setLoadedSeries(latest.series);
      setLoadedRevision(undefined);
      setFollowingScope(undefined);
      setScopeChanged(false);
      setReview(null);
      setReviewOpen(false);
      setFieldError(undefined);
      command.reset();
    } catch (error) {
      setMessage(errorText(error, t('m_c264c7d2dcca')));
    } finally {
      setReviewLoading(false);
    }
  };
  const save = async () => {
    if (
      openingAlarmCheck.current ||
      submitting.current ||
      busy ||
      timingWork.current ||
      pickerWork.current ||
      review ||
      scopeChanged ||
      !draft.title.trim()
    )
      return;
    submitting.current = true;
    setPreparing(true);
    setMessage('');
    setFieldError(undefined);
    try {
      if (!pendingSave.current) {
        if (invalidInterval) {
          setFactsOpen(true);
          return;
        }
        const resolved = preview.data;
        if (
          payload.scheduleIntent === 'set' &&
          recurrence &&
          resolved &&
          !resolved.upcoming.length
        ) {
          setMessage(t('m_dfe0e46b0c94'));
          setFieldError('recurrence');
          return;
        }
        if (creation && !recurrence && resolved?.warnings.length && draft.mode !== 'None') {
          setMessage(resolved.warnings.join('\n'));
          setFieldError('alarmAtMs');
          return;
        }
        if (editingSeries && !recurrence) {
          setMessage(t('m_2ebc6e5d9ec6'));
          setFieldError('recurrence');
          return;
        }
        pendingSave.current = (
          editingSeries && recurrence
            ? {
                ...payload,
                recurrence: cleanRepeat(recurrence),
                kind: followingScope ? 'EditFollowing' : 'EditSeries',
                segmentId: editingSeries.id,
                expectedRevision: editingSeries.revision,
                nominalSlot: followingScope,
                operationId: engine().createOperationId(),
              }
            : editingId
              ? {
                  ...payload,
                  kind: 'Edit',
                  occurrenceId: editingId,
                  expectedRevision: loadedRevision!,
                  operationId: engine().createOperationId(),
                }
              : recurrence
                ? {
                    ...payload,
                    recurrence: cleanRepeat(recurrence),
                    kind: 'CreateSeries',
                    operationId: engine().createOperationId(),
                  }
                : {
                    ...payload,
                    kind: 'Create',
                    operationId: engine().createOperationId(),
                  }
        ) as Command;
      }
      const captured = pendingSave.current;
      savedContext.current = {
        kind: captured.kind,
        mode: 'mode' in captured ? captured.mode : draft.mode,
      };
      const result = await command.mutateAsync(captured);
      setRetrySave(false);
      setSaved(result);
    } catch (error) {
      if (error instanceof CommandError) {
        pendingSave.current = null;
        setRetrySave(false);
        setFieldError(error.field);
        if (error.code?.startsWith('STALE')) {
          await loadReview();
          return;
        }
        focusRejectedTitle.current = error.field === 'title';
      } else setRetrySave(pendingSave.current !== null);
      setMessage(errorText(error, t('m_fe32924b26f0')));
    } finally {
      submitting.current = false;
      setPreparing(false);
    }
  };
  const invalid = (fields: string[]) =>
    fieldError && fields.includes(fieldError) ? message : undefined;
  const dateError = (text: string) => {
    setMessage(text);
  };
  const reviewDetails = (info: EditorDraft['details'], zoneId?: string) =>
    [
      [t('fact_start'), info?.startMs],
      [t('fact_end'), info?.endMs],
      [t('fact_deadline'), info?.deadlineMs],
    ]
      .map(([label, at]) =>
        typeof at === 'number'
          ? label + ' · ' + keepClockTogether(scheduleDateTime(at, zoneId))
          : null,
      )
      .filter(Boolean)
      .join('\n');
  const reviewTiming = (timing: EditorDraft) => {
    const task = timing.mode === 'None';
    const when = timing.allDay
      ? formatDate(timing.eventStartMs, timing.zoneId) + t('m_b3d544d5d55c')
      : formatTime(task ? timing.eventStartMs : timing.alarmAtMs, timing.zoneId);
    return keepClockTogether(
      [
        task ? t('details_task', { time: when }) : when,
        modeLabel(timing.mode),
        timing.allDay && !task && formatTime(timing.alarmAtMs, timing.zoneId),
      ]
        .filter(Boolean)
        .join(' · '),
    );
  };
  const conflictValue = (conflict: DraftConflict, side: 'yours' | 'latest') => {
    const value = conflict[side];
    if (conflict.key === 'details')
      return reviewDetails(value as EditorDraft['details'], zone) || t('details_empty');
    if (conflict.key === 'schedule') {
      const timing = value as EditorDraft & { recurrence?: RecurrenceDraft };
      const other = conflict[side === 'yours' ? 'latest' : 'yours'] as typeof timing;
      const describe = (item: typeof timing) =>
        [reviewTiming(item), repeatLabel(item.recurrence), item.zoneId].join(' · ');
      const summary = describe(timing);
      // Keep older, independently anchored schedules distinguishable even if the clocks match.
      if (summary !== describe(other)) return summary;
      return (
        summary +
        ' · ' +
        t('m_133a152e6e79') +
        formatTime(timing.eventStartMs, timing.zoneId) +
        t('m_b9831a000bec') +
        formatTime(timing.eventEndMs, timing.zoneId) +
        t('m_7b882799eb7b') +
        formatTime(timing.dueAtMs, timing.zoneId) +
        (timing.dueLinked ? t('m_ff97751a740a') : t('m_f35ccd40f211')) +
        ' · ' +
        t('p7_alert_time') +
        ' ' +
        formatTime(timing.alarmAtMs, timing.zoneId) +
        (timing.alarmLinked ? t('m_ff97751a740a') : t('m_f35ccd40f211'))
      );
    }
    if (conflict.key === 'vibration') return value ? t('m_130011756125') : t('m_ca7981b46ecf');
    if (conflict.key === 'listId')
      return value == null
        ? t('m_eacd31d849f9')
        : (lists.data?.find((list) => list.id === value)?.name ?? t('m_3331733936a8'));
    return typeof value === 'string' && value.length ? value : t('m_dc937b598926');
  };
  const disabled =
    !nativeAvailable || busy || !!saved || !!review || scopeChanged || !draft.title.trim();
  const frozen = busy || retrySave || !!review || !!saved;
  useEffect(() => {
    // Wait for Save to release the input. A backgrounded editor must not reopen the keyboard.
    if (!focusRejectedTitle.current || (focused && frozen)) return;
    focusRejectedTitle.current = false;
    if (focused && fieldError === 'title') titleInput.current?.focus();
  }, [fieldError, focused, frozen]);
  const resolvedDraft = { ...draft, ...preview.data };
  const noAlert = draft.mode === 'None';
  const accessIssue = alertAccessIssue(draft.mode, caps.data);
  const oldAccess = !!caps.data && (caps.isStale || caps.isFetching || !!caps.error);
  const accessMessage = accessIssue && t(alertAccessCopy[accessIssue]);
  const listName =
    draft.listId == null
      ? origin.kind === 'list' && origin.listId === null
        ? t('m_eacd31d849f9')
        : undefined
      : (lists.data?.find((list) => list.id === draft.listId)?.name ?? draft.listName);
  const differentZone = zone !== deviceZone() || recurrence?.zoneMode === 'pinned';
  const advancedSummary = [
    recurrence && repeatLabel(recurrence),
    listName,
    draft.allDay && t('m_5770b00a6ef5'),
    hasInformation(draft) && t('additional_details'),
    differentZone && t('ui_agenda_zone', { zone }),
    draft.mode === 'Alarm' &&
      (draft.sound !== baseline.draft.sound ||
        draft.vibration !== baseline.draft.vibration ||
        !!draft.sound ||
        draft.vibration != null) &&
      t('m_8c648567f73c'),
  ]
    .filter(Boolean)
    .join(' · ');
  const reviewed = review?.conflicts.reduce(
    (value, conflict) => chooseConflict(value, conflict, review.choices[conflict.key] ?? 'yours'),
    review.merged,
  );
  const routineEntry = creation && !duplicate && !saveAsNew && !retrySave && (
    <Button
      buttonRef={routineTrigger}
      label={t('p7_make_routine')}
      variant="neutral"
      disabled={frozen || scopeChanged}
      guarded={resolvingTime}
      onPress={() => {
        if (timingWork.current || pickerWork.current) return;
        finishEditing();
        if (dirty) {
          restoreRoutineTrigger();
          router.push({ pathname: '/routine-edit', params: originParams });
        } else router.replace({ pathname: '/routine-edit', params: originParams });
      }}
    />
  );
  return (
    <RouteSheet
      title={t(creation ? 'm_70f22f445886' : 'm_1f1353b055df')}
      inset={creation ? 36 : 16}
      onClose={() => {
        if (!dirty && !retrySave && !busy && !resolvingTime) finishEditing();
        if (router.canGoBack()) router.back();
        else router.replace(secondaryOriginRoute(originParams));
      }}
      footer={
        <>
          <RootNotice disabled={frozen} />
          <BottomActionBar>
            <ActionPair primaryLast>
              {!footerStacked && routineEntry}
              <Button
                label={
                  command.isPending
                    ? t('m_23e39291d613')
                    : preparing
                      ? t('m_dfe40efe921f')
                      : reviewLoading
                        ? t('m_fcc53388888f')
                        : retrySave
                          ? t('m_71fdfa790e50')
                          : t('m_1509f561f241')
                }
                accessibilityHint={!draft.title.trim() ? t('m_8b71decd932a') : undefined}
                busy={busy}
                disabled={disabled}
                guarded={resolvingTime}
                onPress={() => void save()}
              />
            </ActionPair>
          </BottomActionBar>
        </>
      }
    >
      {!!zoneWarning && <ActionFeedback message={zoneWarning} tone="warning" />}
      {!!message &&
        !retrySave &&
        (!fieldError ||
          ![
            'title',
            'alarmAtMs',
            'eventStartMs',
            'recurrence',
            'listId',
            'notes',
            'eventEndMs',
            'allDay',
            'dueAtMs',
            'zoneId',
            'sound',
            'vibration',
          ].includes(fieldError)) && <ActionFeedback message={message} tone="danger" />}
      {retrySave && <ActionFeedback message={t('m_3f0dfa9a5e39')} tone="warning" />}
      {scopeChanged && (
        <Group title={t('m_f5f54f060066')}>
          <View style={{ padding: 14, gap: 12 }}>
            <Status label={t('m_2ebc23f04668')} tone="warning" />
            <Button
              label={t('m_0daa33738c8e')}
              variant="secondary"
              onPress={() => {
                setSaveAsNew(true);
                setScopeChanged(false);
                setReview(null);
                setMessage('');
                setFieldError(undefined);
                command.reset();
              }}
            />
            <Button
              label={t('m_e40b0b94375d')}
              variant="secondary"
              disabled={busy}
              onPress={() =>
                confirm(t('m_4f1821a7834e'), t('m_6f634e9038d9'), [
                  { text: t('m_bbcc810f654f'), style: 'cancel' },
                  {
                    text: t('m_bdc090ec61e3'),
                    style: 'destructive',
                    onPress: () => void reloadCurrent(),
                  },
                ])
              }
            />
          </View>
        </Group>
      )}
      {review && (
        <Group>
          <View style={{ padding: 14, gap: 10 }}>
            <Status label={t('m_bc45a4c01ee7')} tone="warning" />
            <Button
              label={t('m_6a47708f4e14')}
              variant="secondary"
              onPress={() => setReviewOpen(true)}
            />
          </View>
        </Group>
      )}
      {reviewLoading && <ActionFeedback loading message={t('m_914801fd4cfa')} />}
      {saveAsNew && <Copy muted>{t('m_77bcd00eca3e')}</Copy>}
      {/* Keep the native parent stable when Save freezes/unfreezes its descendants. */}
      <View
        collapsable={false}
        pointerEvents={frozen || resolvingTime ? 'none' : 'auto'}
        importantForAccessibility={frozen ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={frozen}
        style={{ gap: 16 }}
      >
        {(editingSeries || (editingId && seed.repeating)) && (
          <Status
            label={t(
              editingSeries
                ? followingScope
                  ? 'm_3374941b0ba2'
                  : 'm_b76950f065f0'
                : 'm_f1f3c6717092',
            )}
            tone="accent"
          />
        )}
        <Field
          composer
          required
          label={t('m_7e8cd2056da7')}
          placeholder={t('m_41f45aa7f7ff')}
          inputRef={titleInput}
          autoFocus={initialTitleFocus}
          value={draft.title}
          multiline
          compactMultiline
          submitBehavior="blurAndSubmit"
          enterKeyHint="done"
          onSubmitEditing={() => titleInput.current?.blur()}
          editable={!frozen}
          onChangeText={(title) => patch({ title })}
          maxLength={200}
          error={invalid(['title'])}
        />
        <DateTimeFields
          value={
            noAlert
              ? resolvedDraft.eventStartMs
              : draft.allDay
                ? draft.alarmAtMs
                : resolvedDraft.alarmAtMs
          }
          dateValue={draft.allDay ? resolvedDraft.eventStartMs : undefined}
          onDateChange={draft.allDay ? moveEvent : undefined}
          zoneId={zone}
          dateLabel={draft.allDay ? t('editor_event_date') : undefined}
          timeMode={draft.allDay ? (noAlert ? 'hidden' : 'allDayAlert') : 'time'}
          onError={dateError}
          onResolvingChange={trackPickerWork}
          onAdjustment={(adjustment) => {
            if (adjustment === 'none') return;
            const warning = t(adjustment === 'gapForward' ? 'm_83223dda3625' : 'm_aaf590016b10');
            setZoneWarning((current) =>
              current.includes(warning) ? current : [current, warning].filter(Boolean).join(' '),
            );
          }}
          onChange={noAlert ? moveEvent : moveAlert}
          disabled={frozen}
        />
        {invalid(['alarmAtMs']) && <ActionFeedback message={message} tone="danger" />}
        {noAlert && invalid(['eventStartMs']) && <ActionFeedback message={message} tone="danger" />}
        <ComposerAlertModes
          value={draft.mode ?? 'Alarm'}
          selectedRef={alertModeTrigger}
          disabled={frozen}
          onChange={(mode) => patch({ mode })}
        />
        {nativeAvailable && !noAlert && (accessIssue || oldAccess || caps.error) && (
          <RowSupport>
            <Copy muted>
              {caps.isFetching
                ? t('m_9c3f5ca13afe')
                : caps.error
                  ? t('m_284323d925fe')
                  : oldAccess
                    ? t('permission_outdated')
                    : accessMessage}
            </Copy>
            {oldAccess && (
              <Copy muted size={14}>
                {t('permission_previous_at', {
                  state: t(
                    accessIssue ? alertAccessStatus[accessIssue] : 'editor_alert_access_allowed',
                  ),
                  time: shortDateTime(caps.data!.observedAtMs),
                })}
              </Copy>
            )}
            <Button
              buttonRef={alarmCheckTrigger}
              label={t('m_b7902c54f3ec')}
              variant="secondary"
              disabled={frozen || resolvingTime}
              onPress={() => {
                if (
                  !focused ||
                  openingAlarmCheck.current ||
                  submitting.current ||
                  pendingSave.current ||
                  timingWork.current ||
                  pickerWork.current ||
                  frozen
                )
                  return;
                openingAlarmCheck.current = true;
                finishEditing();
                restoreAlarmCheckTrigger();
                router.push({ pathname: '/alarm-check', params: originParams });
              }}
            />
          </RowSupport>
        )}
        {footerStacked && routineEntry}
        {preview.error && (
          <>
            <ActionFeedback message={t('m_f5c72a8860c3')} tone="warning" />
            <Button
              label={t('m_942087cc2d41')}
              variant="secondary"
              disabled={frozen}
              onPress={() => void preview.refetch()}
            />
          </>
        )}
        <Disclosure
          title={t(creation ? 'p7_more_schedule' : 'm_cd3b1cbbbae9')}
          icon="repeat"
          summary={advancedSummary || undefined}
          initial={!creation}
          forceOpen={
            !!invalid([
              'recurrence',
              'listId',
              'notes',
              'eventStartMs',
              'eventEndMs',
              'allDay',
              'dueAtMs',
              'zoneId',
              'sound',
              'vibration',
            ])
          }
        >
          <ConnectedGroup>
            <Toggle
              key="all-day"
              icon="event"
              label={t('m_5770b00a6ef5')}
              value={!!draft.allDay}
              disabled={frozen}
              onChange={changeAllDay}
            />
            {!editingId && (
              <View key="repeat">
                <RepeatForm
                  disabled={frozen}
                  value={recurrence}
                  onChange={applyRepeat}
                  startMs={draft.eventStartMs}
                  zoneId={zone}
                  previewDraft={draft}
                />
                {invalid(['recurrence']) && (
                  <RowSupport>
                    <Status label={message} tone="danger" />
                  </RowSupport>
                )}
              </View>
            )}
            <View key="list">
              <ListPicker
                value={draft.listId ?? null}
                onChange={(listId) => patch({ listId, listName: '' })}
                disabled={frozen}
              />
              {invalid(['listId']) && (
                <RowSupport>
                  <Status label={message} tone="danger" />
                </RowSupport>
              )}
            </View>
            {!recurrence && (
              <TimeZoneField
                key="zone"
                value={zone}
                atMs={draft.eventStartMs}
                disabled={frozen}
                onChange={(next) => {
                  void changeZone(next, undefined).catch(() => {});
                }}
                error={invalid(['zoneId'])}
              />
            )}
            <SettingRow
              key="information"
              intent="navigation"
              icon="info"
              buttonRef={factsTrigger}
              label={t('additional_details')}
              value={t(hasInformation(draft) ? 'additional_present' : 'additional_add')}
              disabled={frozen}
              onPress={() => {
                Keyboard.dismiss();
                setFactsOpen(true);
              }}
            />
          </ConnectedGroup>
          {invalidInterval && <ActionFeedback tone="danger" message={t('details_invalid')} />}
          {invalid(['notes', 'eventEndMs', 'dueAtMs', 'allDay']) && (
            <ActionFeedback message={message} tone="danger" />
          )}
          {draft.mode === 'Alarm' && (
            <Disclosure title={t('m_8c648567f73c')} forceOpen={!!invalid(['sound', 'vibration'])}>
              <ConnectedGroup>
                <SoundPicker
                  key="sound"
                  value={draft.sound ?? settings.data?.sound ?? 'remilo'}
                  onChange={(sound) => patch({ sound })}
                  disabled={frozen}
                />
                <Toggle
                  key="vibration"
                  icon="vibration"
                  label={t('m_59e1fd02f6c2')}
                  value={draft.vibration ?? settings.data?.vibration ?? true}
                  disabled={frozen}
                  onChange={(vibration) => patch({ vibration })}
                />
              </ConnectedGroup>
            </Disclosure>
          )}
        </Disclosure>
        {preview.data && (
          <>
            {recurrence && (
              <Group title={t('m_2cc2a7090f66')}>
                {preview.data.upcoming.map((slot) => (
                  <View key={slot.nominalSlot} style={{ padding: 12, gap: 3 }}>
                    <Copy size={14}>
                      {formatTime(noAlert ? slot.eventStartMs : slot.alarmAtMs, slot.zoneId)}
                    </Copy>
                    <Copy muted size={13}>
                      {slot.adjusted ? t('m_05aa0106edd0') : ''}
                      {noAlert ? t('m_d1af410eb4d0') : modeLabel(draft.mode)}
                    </Copy>
                  </View>
                ))}
                {preview.data.upcoming.length < 3 && (
                  <Copy muted size={13}>
                    {t('m_07714689fced')}
                  </Copy>
                )}
              </Group>
            )}
            {preview.data.warnings.map((warning) => (
              <ActionFeedback tone="warning" message={warning} key={warning} />
            ))}
          </>
        )}
        {editingSeries && (
          <Copy muted size={13}>
            {t('m_197c9d025305')}
            {editingSeries.state === 'Paused' ? t('m_dd7df50aa500') : ''}
          </Copy>
        )}
      </View>
      <AdditionalDetailsSheet
        visible={factsOpen}
        onClose={() => {
          if (!pickerWork.current) setFactsOpen(false);
        }}
        record={draft}
        target={noAlert ? draft.eventStartMs : draft.alarmAtMs}
        update={patch}
        disabled={frozen || resolvingTime}
        onResolvingChange={trackPickerWork}
        returnFocusRef={factsTrigger}
      />
      {command.error instanceof CommandError &&
        command.error.code?.startsWith('STALE') &&
        !review &&
        !scopeChanged && (
          <Button
            label={t('m_ba805b089799')}
            variant="secondary"
            disabled={busy}
            onPress={() => void loadReview()}
          />
        )}
      <Sheet
        purpose="form"
        title={t('m_6a47708f4e14')}
        visible={reviewOpen && !!review}
        onClose={() => setReviewOpen(false)}
      >
        <Copy muted>{t('m_bfc89b6b5977')}</Copy>
        {review?.conflicts.map((conflict) => (
          <ConnectedGroup radioGroup key={conflict.key} title={conflict.label}>
            <Choice
              label={t('m_8b49b125b4f7') + conflictValue(conflict, 'yours')}
              selected={review.choices[conflict.key] === 'yours'}
              onPress={() =>
                setReview(
                  (current) =>
                    current && {
                      ...current,
                      choices: { ...current.choices, [conflict.key]: 'yours' },
                    },
                )
              }
            />
            <Choice
              label={t('m_12b314ec08eb') + conflictValue(conflict, 'latest')}
              selected={review.choices[conflict.key] === 'latest'}
              onPress={() =>
                setReview(
                  (current) =>
                    current && {
                      ...current,
                      choices: { ...current.choices, [conflict.key]: 'latest' },
                    },
                )
              }
            />
          </ConnectedGroup>
        ))}
        {!review?.conflicts.length && <Copy>{t('m_9f44826b3291')}</Copy>}
        {reviewed && (
          <Group title={t('m_a7af60ac4952')}>
            <View style={{ padding: 14, gap: 8 }}>
              <Copy>{reviewed.draft.title}</Copy>
              <Copy size={14}>{reviewTiming(reviewed.draft)}</Copy>
              {!!reviewDetails(reviewed.draft.details, reviewed.draft.zoneId) && (
                <Copy size={14}>
                  {reviewDetails(reviewed.draft.details, reviewed.draft.zoneId)}
                </Copy>
              )}
              <Copy size={14}>{repeatLabel(reviewed.recurrence)}</Copy>
              <Copy muted size={13}>
                {reviewed.draft.zoneId} ·{' '}
                {reviewed.draft.listId == null
                  ? t('m_eacd31d849f9')
                  : (lists.data?.find((list) => list.id === reviewed.draft.listId)?.name ??
                    t('m_3331733936a8'))}
              </Copy>
              {!!reviewed.draft.notes && (
                <Disclosure title={t('m_8a7525b1492f')}>
                  <Copy>{reviewed.draft.notes}</Copy>
                </Disclosure>
              )}
            </View>
          </Group>
        )}
        <Button
          label={t('m_afbcdf6df605')}
          disabled={!!review && !reviewChoicesComplete(review.conflicts, review.choices)}
          onPress={() => applyReview()}
        />
        <Button
          label={t('m_cb5bbbf3fd17')}
          variant="secondary"
          onPress={() =>
            confirm(t('m_429d9268fd98'), t('m_7f95399f0f5d'), [
              { text: t('m_bbcc810f654f'), style: 'cancel' },
              { text: t('m_bdc090ec61e3'), style: 'destructive', onPress: () => applyReview(true) },
            ])
          }
        />
      </Sheet>
    </RouteSheet>
  );
}
