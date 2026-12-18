import { useChildRouteReturnFocus, useRouteFocus } from '../ui/route-focus';
import { errorText, t as currentText, t } from '../localization';
import { useLocalizedState, useTranslation } from '../localization/react';
import { useTimeFormatting, useTimeDisplay } from '../ui/time-display';
import { useQuery } from '@tanstack/react-query';
import { usePreventRemove } from 'expo-router/react-navigation';
import { Redirect, router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
  hasSeparateEvent,
  moveDraftAlert,
  moveIndependentEvent,
  moveDraftDue,
  moveDraftEvent,
  relinkTimedSnapshot,
  reviewedTimedSnapshot,
  reviewChoicesComplete,
  reviewEditorDraft,
  type DraftConflict,
  type EditorDraft,
  type EditorState,
  type TimedDraftSnapshot,
} from '../domain/editor-draft';
import { saveFeedback, type SaveContext } from '../domain/save-feedback';

import { cleanRepeat, repeatLabel } from '../domain/repeat';
import {
  creationOrigin,
  retainedOriginParams,
  secondaryOriginRoute,
  type OriginParams,
} from '../domain/navigation';
import { modeLabel } from '../domain/presentation';
import { deviceZone } from '../domain/time';
import {
  ActionFeedback,
  BottomActionBar,
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  DateField,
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
import { RouteSheet } from '../ui/route-sheet';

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
  const source = useQuery({
    queryKey: ['editor-source', id, params.segmentId, params.following],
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
      key={id ?? params.segmentId ?? 'new'}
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
  const { formatTime, eventRange, scheduleDateTime } = useTimeFormatting();
  const { focused } = useRouteFocus();
  const settings = useSettings(),
    command = useCommand(),
    navigation = useNavigation();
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
  const caps = useCapabilities(),
    timeDisplay = useTimeDisplay();
  const timingWork = useRef(false);
  const timedSnapshot = useRef<TimedDraftSnapshot | null>(null);
  const titleInput = useRef<TextInput>(null),
    notesInput = useRef<TextInput>(null);
  const routineTrigger = useRef<View>(null);
  const restoreRoutineTrigger = useChildRouteReturnFocus(routineTrigger);
  const [initialTitleFocus] = useState(
    () => !id && !seed.series && !duplicate && !seed.state.draft.title.trim(),
  );
  const finishEditing = useCallback(() => {
    titleInput.current?.blur();
    notesInput.current?.blur();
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
  usePreventRemove(
    !saved && (dirty || retrySave || preparing || command.isPending || resolvingPicker),
    ({ data }) => {
      if (retrySave || pendingSave.current || command.isPending) {
        confirm(t('m_31442c166f10'), t('m_341b6b4fb929'));
        return;
      }
      if (preparing || pickerWork.current) {
        confirm(t('m_d8eb10e04288'), t('m_27b05dc65c32'));
        return;
      }
      confirm(t('m_85bcf41666a5'), t('m_2a6bb39d73ff'), [
        { text: t('m_e76fd2add010'), style: 'cancel' },
        {
          text: t('m_eb1a70e39274'),
          style: 'destructive',
          onPress: () => {
            finishEditing();
            navigation.dispatch(data.action);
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
      !timingWork.current &&
      (!pickerWork.current || 'title' in value || 'notes' in value)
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
    setPreparing(true);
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
      setPreparing(false);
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
  const moveEventStart = (value: number) => {
    return updateTiming(
      () => moveIndependentEvent(draft, value, (input) => engine().convertTime(input)),
      'eventStartMs',
    ).catch(() => {});
  };
  const changeDue = (value: number) => {
    return updateTiming(
      () => moveDraftDue(draft, value, (input) => engine().convertTime(input)),
      'dueAtMs',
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
  const payload = Object.fromEntries(
    Object.entries({
      ...draft,
      ...(recurrence ? { recurrence: cleanRepeat(recurrence) } : {}),
      ...(draft.allDay && draft.dueLinked ? { dueAtMs: undefined } : {}),
      ...(draft.allDay && draft.alarmLinked ? { alarmAtMs: undefined } : {}),
    }).filter(([key, value]) => key !== 'listName' && value !== undefined),
  );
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
        const resolved = preview.data;
        if (recurrence && resolved && !resolved.upcoming.length) {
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
  const conflictValue = (conflict: DraftConflict, side: 'yours' | 'latest') => {
    const value = conflict[side];
    if (conflict.key === 'schedule') {
      const timing = value as EditorDraft & { recurrence?: RecurrenceDraft };
      return (
        t('m_133a152e6e79') +
        formatTime(timing.eventStartMs, timing.zoneId) +
        (timing.allDay
          ? t('m_b3d544d5d55c')
          : t('m_b9831a000bec') + formatTime(timing.eventEndMs, timing.zoneId)) +
        t('m_7b882799eb7b') +
        formatTime(timing.dueAtMs, timing.zoneId) +
        (timing.dueLinked ? t('m_ff97751a740a') : t('m_f35ccd40f211')) +
        ' · ' +
        (timing.mode === 'None'
          ? t('m_d1af410eb4d0')
          : modeLabel(timing.mode) +
            ' ' +
            formatTime(timing.alarmAtMs, timing.zoneId) +
            (timing.alarmLinked ? t('m_ff97751a740a') : t('m_f35ccd40f211'))) +
        ' · ' +
        repeatLabel(timing.recurrence) +
        ' · ' +
        timing.zoneId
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
    !nativeAvailable ||
    busy ||
    resolvingPicker ||
    !!saved ||
    !!review ||
    scopeChanged ||
    !draft.title.trim();
  const frozen = busy || retrySave || !!review || !!saved;
  const resolvedDraft = { ...draft, ...preview.data };
  const noAlert = draft.mode === 'None';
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
    hasSeparateEvent(resolvedDraft) && t('p7_event_summary', { time: eventRange(resolvedDraft) }),
    draft.dueLinked === false &&
      t('p7_due_summary', { time: formatTime(resolvedDraft.dueAtMs, zone) }),
    !noAlert &&
      (draft.allDay || draft.alarmLinked === false) &&
      t(draft.alarmLinked === false ? 'p7_separate_alert' : 'p7_alert_summary', {
        time: scheduleDateTime(resolvedDraft.alarmAtMs, zone),
      }),
    differentZone && t('ui_agenda_zone', { zone }),
    draft.mode === 'Alarm' &&
      (draft.sound !== baseline.draft.sound ||
        draft.vibration !== baseline.draft.vibration ||
        !!draft.sound ||
        draft.vibration != null) &&
      t('m_8c648567f73c'),
    draft.notes && t('m_8a7525b1492f'),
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
      disabled={frozen || resolvingPicker || scopeChanged}
      onPress={() => {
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
        if (!dirty && !retrySave && !busy) finishEditing();
        if (router.canGoBack()) router.back();
        else router.replace(secondaryOriginRoute(originParams));
      }}
      footer={
        <>
          <RootNotice disabled={frozen} />
          <BottomActionBar>
            {!footerStacked && routineEntry && <View style={{ flex: 1 }}>{routineEntry}</View>}
            <View style={{ flex: 1.15, minWidth: 0 }}>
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
                onPress={() => void save()}
              />
            </View>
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
        pointerEvents={frozen ? 'none' : 'auto'}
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
          composer
          timeLabel={noAlert ? undefined : t('p7_alert_time')}
          value={noAlert ? resolvedDraft.eventStartMs : resolvedDraft.alarmAtMs}
          dateValue={draft.allDay ? resolvedDraft.eventStartMs : undefined}
          onDateChange={draft.allDay ? moveEvent : undefined}
          zoneId={zone}
          allDay={!!draft.allDay}
          onError={dateError}
          onResolvingChange={trackPickerWork}
          onChange={noAlert ? moveEvent : moveAlert}
          disabled={frozen}
        />
        {invalid(['alarmAtMs']) && <ActionFeedback message={message} tone="danger" />}
        {noAlert && invalid(['eventStartMs']) && <ActionFeedback message={message} tone="danger" />}
        <ComposerAlertModes
          value={draft.mode ?? 'Alarm'}
          disabled={frozen}
          onChange={(mode) => patch({ mode })}
        />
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
            <Toggle
              key="all-day"
              label={t('m_5770b00a6ef5')}
              value={draft.allDay ?? false}
              disabled={frozen}
              onChange={changeAllDay}
            />
            {invalid(['allDay']) && <ActionFeedback message={message} tone="danger" />}
          </ConnectedGroup>
          <Disclosure
            title={t('m_6239b93e96e9')}
            initial={!!draft.notes}
            forceOpen={!!invalid(['notes'])}
          >
            <Field
              label={t('m_8a7525b1492f')}
              inputRef={notesInput}
              value={draft.notes}
              onChangeText={(notes) => patch({ notes })}
              multiline
              maxLength={10_000}
              error={invalid(['notes'])}
            />
          </Disclosure>
          <Disclosure
            title={t('m_22609ce661b0')}
            icon="event"
            summary={hasSeparateEvent(resolvedDraft) ? eventRange(resolvedDraft) : undefined}
            forceOpen={
              (!noAlert && !!invalid(['eventStartMs', 'allDay', 'eventEndMs'])) ||
              !!invalid(['eventEndMs'])
            }
          >
            <ConnectedGroup
              footer={
                invalid(['eventStartMs', 'allDay', 'eventEndMs']) ? (
                  <Status label={message} tone="danger" />
                ) : undefined
              }
            >
              {!noAlert && !draft.allDay && (
                <View key="start">
                  <RowSupport>
                    <Copy muted size={14}>
                      {t('m_1d7fc661c9ce')}
                    </Copy>
                  </RowSupport>
                  <DateTimeFields
                    labelPrefix={t('m_4e1f49a9c8ae')}
                    value={resolvedDraft.eventStartMs}
                    zoneId={zone}
                    allDay={!!draft.allDay}
                    onError={dateError}
                    onResolvingChange={trackPickerWork}
                    onChange={moveEventStart}
                    disabled={frozen}
                  />
                </View>
              )}
              {!draft.allDay && (
                <DateField
                  key="ends"
                  label={t('m_e98982c9f2ba')}
                  value={draft.eventEndMs}
                  zoneId={zone}
                  onError={dateError}
                  onResolvingChange={trackPickerWork}
                  onChange={(eventEndMs) => {
                    if (eventEndMs !== draft.eventEndMs)
                      patch({ eventEndMs, ...(!noAlert ? { alarmLinked: false } : {}) });
                  }}
                  disabled={frozen}
                />
              )}
            </ConnectedGroup>
          </Disclosure>
          <Disclosure
            title={t('m_fd7a9893f84d')}
            icon="settings"
            forceOpen={!!invalid(['dueAtMs', 'zoneId']) || (noAlert && !!invalid(['allDay']))}
          >
            <View style={{ gap: space.md }}>
              <Copy muted size={14}>
                {t(draft.allDay ? 'p7_all_day_links' : 'p7_timing_links')}
              </Copy>
              <ConnectedGroup
                footer={invalid(['dueAtMs']) ? <Status label={message} tone="danger" /> : undefined}
              >
                <Toggle
                  key="due-link"
                  label={t('m_507753221ac2')}
                  value={draft.dueLinked ?? true}
                  disabled={frozen}
                  onChange={(dueLinked) => {
                    if (dueLinked && !pendingSave.current && !timingWork.current)
                      timedSnapshot.current = relinkTimedSnapshot(timedSnapshot.current, 'due');
                    const dueAtMs = dueLinked
                      ? draft.allDay
                        ? (preview.data?.eventEndMs ?? draft.eventEndMs)
                        : draft.eventStartMs
                      : (preview.data?.dueAtMs ?? draft.dueAtMs);
                    patch({
                      dueLinked,
                      dueAtMs,
                      ...(dueLinked && draft.alarmLinked && !draft.allDay
                        ? { alarmAtMs: dueAtMs }
                        : {}),
                    });
                  }}
                />
                {!draft.dueLinked && (
                  <DateField
                    key="due"
                    label={t('m_9071738f1459')}
                    value={draft.dueAtMs}
                    zoneId={zone}
                    onError={dateError}
                    onResolvingChange={trackPickerWork}
                    onChange={changeDue}
                    disabled={frozen}
                  />
                )}
              </ConnectedGroup>
              {draft.mode !== 'None' && (
                <ConnectedGroup>
                  <Toggle
                    key="alert-link"
                    label={
                      draft.allDay
                        ? modeLabel(draft.mode) + t('m_292c0d004ff0')
                        : modeLabel(draft.mode) + t('m_5be8b201f432')
                    }
                    value={draft.alarmLinked ?? true}
                    disabled={frozen}
                    onChange={(alarmLinked) => {
                      if (alarmLinked && !pendingSave.current && !timingWork.current)
                        timedSnapshot.current = relinkTimedSnapshot(timedSnapshot.current, 'alarm');
                      patch({
                        alarmLinked,
                        alarmAtMs:
                          alarmLinked && !draft.allDay
                            ? (preview.data?.dueAtMs ?? draft.dueAtMs)
                            : (preview.data?.alarmAtMs ?? draft.alarmAtMs),
                      });
                    }}
                  />
                  {draft.allDay && (
                    <DateField
                      key="alert-time"
                      label={t('p7_alert_date_time')}
                      value={resolvedDraft.alarmAtMs}
                      zoneId={zone}
                      onChange={moveAlert}
                      onError={dateError}
                      onResolvingChange={trackPickerWork}
                      disabled={frozen || (draft.alarmLinked !== false && !preview.data)}
                    />
                  )}
                </ConnectedGroup>
              )}
              {!recurrence && (
                <ConnectedGroup
                  footer={
                    <Copy muted size={13}>
                      {t('m_a367dcc89451')}
                    </Copy>
                  }
                >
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
                </ConnectedGroup>
              )}
            </View>
          </Disclosure>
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
        title={t('m_6a47708f4e14')}
        visible={reviewOpen && !!review}
        onClose={() => setReviewOpen(false)}
      >
        <Copy muted>{t('m_bfc89b6b5977')}</Copy>
        {review?.conflicts.map((conflict) => (
          <Group key={conflict.key} title={conflict.label}>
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
          </Group>
        ))}
        {!review?.conflicts.length && <Copy>{t('m_9f44826b3291')}</Copy>}
        {reviewed && (
          <Group title={t('m_a7af60ac4952')}>
            <View style={{ padding: 14, gap: 8 }}>
              <Copy>{reviewed.draft.title}</Copy>
              <Copy size={14}>
                {t('m_81e3da2d16a6')}
                {formatTime(reviewed.draft.eventStartMs, reviewed.draft.zoneId)}
                {reviewed.draft.allDay ? t('m_b3d544d5d55c') : ''}
              </Copy>
              <Copy size={14}>
                {t('m_df5b477708b5')}
                {formatTime(reviewed.draft.dueAtMs, reviewed.draft.zoneId)}
              </Copy>
              <Copy size={14}>
                {reviewed.draft.mode === 'None'
                  ? t('m_d1af410eb4d0')
                  : modeLabel(reviewed.draft.mode) +
                    ': ' +
                    formatTime(reviewed.draft.alarmAtMs, reviewed.draft.zoneId)}
              </Copy>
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
