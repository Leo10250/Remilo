import { useRouteFocus } from '../ui/route-focus';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';
import type { RoutineCommand, RoutinePlan } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { editorSourceKey } from '../domain/query-refresh';
import { editorDraft } from '../domain/editor-draft';
import { creationOrigin, retainedOriginParams, type OriginParams } from '../domain/navigation';
import {
  weekdayRoutineBuilder,
  initialRoutineWeekday,
  routineBuilderPayload,
} from '../domain/routine-builder';
import { validRoutineDays } from '../domain/routine-editor-draft';
import { civilAt } from '../domain/time';
import { useTranslation } from '../localization/react';
import { errorText } from '../localization';
import {
  ActionFeedback,
  BottomActionBar,
  Button,
  ConnectedGroup,
  Copy,
  Disclosure,
  Field,
  IconButton,
  QueryState,
  Sheet,
} from '../ui/components';
import { useAppearanceConfirmation } from '../ui/confirmation';
import { useExerciseImageLeases } from '../ui/exercise-images';
import { notify } from '../ui/feedback';
import { CommandRecovery, ListPicker, returnToOrigin, useCapturedCommand } from '../ui/navigation';
import { engine, nativeAvailable, useCapabilities } from '../ui/native';
import { RoutineActions } from '../ui/routine-actions';
import { RoutineBuilderFields, RoutinePresetField } from '../ui/routine-builder';
import { RoutineChangeReview } from '../ui/routine-editor';
import { RoutineTimingField } from '../ui/routine-timing';
import { RouteSheet, useSheetDispatch } from '../ui/route-sheet';
import { useAppearanceHold } from '../ui/theme';
import { useTimeFormatting } from '../ui/time-display';

type Params = OriginParams & { routineId?: string; copyRoutine?: string };

export default function RoutineEditor() {
  const t = useTranslation(),
    params = useLocalSearchParams<Params>(),
    [epoch, setEpoch] = useState(0);
  const id = params.routineId ?? params.copyRoutine;
  const editing = params.routineId !== undefined || params.copyRoutine !== undefined;
  const { focused } = useRouteFocus();
  const mount = useId();
  const query = useQuery({
    queryKey: editorSourceKey(mount, 'routine-editor-source', params.routineId, params.copyRoutine),
    gcTime: 0,
    enabled: focused && nativeAvailable && editing,
    queryFn: async () => {
      const plan = (await engine().queryRoutines()).find((value) => value.id === id);
      if (!plan) throw new Error(t('routine_load_error'));
      return plan;
    },
  });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/routines'));
  if (!nativeAvailable || (editing && !query.data))
    return (
      <RouteSheet editor title={t(editing ? 'routine_edit' : 'routine_new')} onClose={back}>
        {!nativeAvailable ? (
          <Copy>{t('m_00b26ac6b4a0')}</Copy>
        ) : (
          <QueryState
            loading={query.isLoading}
            error={query.error}
            empty={false}
            onRetry={() => void query.refetch()}
          />
        )}
      </RouteSheet>
    );
  return (
    <RoutineEditorForm
      key={JSON.stringify([params.routineId, params.copyRoutine, epoch])}
      plan={query.data}
      duplicate={!!params.copyRoutine}
      params={retainedOriginParams(params)}
      onReload={async () => {
        const result = await query.refetch();
        if (result.error) throw result.error;
        if (result.data) setEpoch((value) => value + 1);
      }}
    />
  );
}

function RoutineEditorForm({
  plan,
  duplicate,
  params,
  onReload,
}: {
  plan?: RoutinePlan;
  duplicate: boolean;
  params: OriginParams;
  onReload: () => Promise<void>;
}) {
  const t = useTranslation(),
    confirm = useAppearanceConfirmation(),
    dispatch = useSheetDispatch(),
    caps = useCapabilities(),
    { formatDate, formatTime } = useTimeFormatting();
  useAppearanceHold(true);
  // Background queries may refresh, but only explicit Reload may replace a draft's revision.
  const [loadedPlan, setLoadedPlan] = useState(plan);
  const [origin] = useState(() => creationOrigin(params));
  const [builder, setBuilder] = useState(() =>
    weekdayRoutineBuilder(plan, duplicate ? () => engine().createOperationId() : undefined),
  );
  const [initialDay] = useState(() =>
    initialRoutineWeekday(builder.days, (new Date().getDay() + 6) % 7, !plan, duplicate),
  );
  const [startsOn, setStartsOn] = useState(() =>
    plan && !duplicate ? plan.startsOn : civilAt(Date.now()).slice(0, 10),
  );
  const [draft, setDraft] = useState(() => {
    const value = editorDraft({
      title: plan ? (duplicate ? plan.title.slice(0, 193) + t('m_d75612450689') : plan.title) : '',
      notes: plan?.notes ?? '',
      mode: plan?.mode ?? 'Notification',
      listId: plan?.listId ?? (origin.kind === 'list' ? origin.listId : null),
      sound: plan?.sound ?? 'remilo',
      vibration: plan?.vibration ?? false,
    });
    if (plan)
      value.alarmAtMs = new Date(
        `${plan.startsOn}T${String(Math.floor(plan.minutes / 60)).padStart(2, '0')}:${String(plan.minutes % 60).padStart(2, '0')}:00`,
      ).getTime();
    return value;
  });
  const [baseline] = useState(() => JSON.stringify({ draft, builder, startsOn })),
    [openedDate] = useState(() => civilAt(Date.now()).slice(0, 10));
  const [attempted, setAttempted] = useState(false),
    [saved, setSaved] = useState(false),
    [menu, setMenu] = useState(false);
  const [preparing, setPreparing] = useState(false),
    [readError, setReadError] = useState(''),
    [reviewing, setReviewing] = useState(false);
  const left = useRef(false),
    preparingRef = useRef(false);
  const titleRef = useRef<TextInput>(null),
    notesRef = useRef<TextInput>(null);
  const existing = loadedPlan && !duplicate ? loadedPlan : undefined;
  const latest = plan && existing && plan.revision !== existing.revision ? plan : undefined;
  const { focused } = useRouteFocus();
  const lists = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().getLists(),
    enabled: focused && nativeAvailable,
  });
  const payload = {
    title: draft.title,
    notes: draft.notes,
    minutes: new Date(draft.alarmAtMs).getHours() * 60 + new Date(draft.alarmAtMs).getMinutes(),
    mode: draft.mode ?? 'Notification',
    listId: draft.listId ?? null,
    sound: draft.sound,
    vibration: draft.vibration,
    ...routineBuilderPayload(builder),
  };
  const valid = !!draft.title.trim() && validRoutineDays(payload.days);
  const dirty = JSON.stringify({ draft, builder, startsOn }) !== baseline;
  const action = useCapturedCommand((_job, result) => {
    if (result.status === 'Applied' || result.status === 'Blocked') {
      const next =
        !existing && result.routine && result.nextRoutineDate
          ? { id: result.routine.id, date: result.nextRoutineDate }
          : undefined;
      notify({
        message: next
          ? t(
              result.status === 'Blocked'
                ? 'p7_routine_saved_blocked_date'
                : 'p7_routine_saved_date',
              {
                date: formatDate(new Date(next.date + 'T12:00:00').getTime()),
              },
            )
          : t(
              result.status === 'Blocked'
                ? 'p7_routine_saved_blocked'
                : existing
                  ? 'routine_saved_changes'
                  : 'routine_saved',
            ),
        tone: result.status === 'Blocked' ? 'warning' : 'success',
        persistent: result.status === 'Blocked',
        action: next ? { label: t('p7_open_routine_date'), routineSession: next } : undefined,
      });
      setSaved(true);
      return false;
    }
  });
  const frozen = action.guarded || saved || preparing;
  const leave = () => {
    titleRef.current?.blur();
    notesRef.current?.blur();
    Keyboard.dismiss();
    if (router.canGoBack()) router.back();
    else if (origin.kind === 'list') returnToOrigin(origin);
    else router.replace('/routines');
  };
  useEffect(() => {
    if (saved && !action.guarded && !left.current) {
      left.current = true;
      leave();
    }
  });
  usePreventRemove(!saved && (dirty || preparing) && !action.guarded, ({ data }) => {
    if (preparingRef.current) {
      confirm(t('m_d8eb10e04288'), t('m_27b05dc65c32'));
      return;
    }
    confirm(t('m_85bcf41666a5'), t('routine_discard_hint'), [
      { text: t('m_e76fd2add010'), style: 'cancel' },
      {
        text: t('m_eb1a70e39274'),
        style: 'destructive',
        onPress: () => {
          Keyboard.dismiss();
          dispatch(data.action);
        },
      },
    ]);
  });
  useExerciseImageLeases([...builder.sharedSteps, ...builder.days.flatMap((day) => day.exercises)]);
  const session = useQuery({
    queryKey: ['routine-edit-progress', existing?.id],
    enabled: focused && !!existing,
    queryFn: () => engine().getRoutineSession(existing!.id, null),
  });
  const today = session.data?.date ?? openedDate,
    weekday = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
  const remainingIds = new Set(payload.days[weekday].exercises.map((step) => step.id));
  const removedChecks =
    session.data && !session.data.ended
      ? session.data.steps.filter((step) => step.completed && !remainingIds.has(step.id)).length
      : 0;
  const preview = useQuery({
    queryKey: ['routine-preview', payload, startsOn, existing?.id],
    enabled: focused && valid && !frozen,
    queryFn: () =>
      engine().previewRoutine({
        ...payload,
        startsOn,
        ...(existing ? { routineId: existing.id } : {}),
      }),
  });
  const save = async () => {
    if (action.isGuarded() || saved || preparingRef.current || latest) return;
    setAttempted(true);
    if (!valid) {
      if (!draft.title.trim()) titleRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    preparingRef.current = true;
    setPreparing(true);
    setReadError('');
    try {
      const latestSession = existing ? await engine().getRoutineSession(existing.id, null) : null;
      const currentWeekday = latestSession
        ? (new Date(`${latestSession.date}T12:00:00`).getDay() + 6) % 7
        : weekday;
      const currentIds = new Set(payload.days[currentWeekday].exercises.map((step) => step.id));
      const currentRemoved =
        latestSession && !latestSession.ended
          ? latestSession.steps.filter((step) => step.completed && !currentIds.has(step.id)).length
          : 0;
      const command: RoutineCommand = existing
        ? {
            kind: 'EditRoutine',
            routineId: existing.id,
            expectedRevision: existing.revision,
            operationId: engine().createOperationId(),
            ...payload,
          }
        : {
            kind: 'CreateRoutine',
            startsOn,
            operationId: engine().createOperationId(),
            ...payload,
          };
      const submit = () => void action.execute({ command, success: t('routine_saved_changes') });
      if (currentRemoved)
        confirm(
          t('routine_change_review'),
          t('routine_checks_removed', { count: currentRemoved }),
          [
            { text: t('m_19766ed6ccb2'), style: 'cancel' },
            { text: t('m_1509f561f241'), onPress: submit },
          ],
        );
      else submit();
    } catch (reason) {
      setReadError(errorText(reason, t('routine_load_error')));
    } finally {
      preparingRef.current = false;
      setPreparing(false);
    }
  };
  const reload = () =>
    confirm(t('routine_reload'), t('routine_child_discard_hint'), [
      { text: t('m_19766ed6ccb2'), style: 'cancel' },
      {
        text: t('routine_load_latest'),
        style: 'destructive',
        onPress: () =>
          void onReload().catch((reason) =>
            setReadError(errorText(reason, t('routine_load_error'))),
          ),
      },
    ]);
  const noAlert = draft.mode === 'None';
  return (
    <RouteSheet
      editor
      title={t(existing ? 'routine_edit' : 'routine_new')}
      onClose={leave}
      actions={
        existing ? (
          <IconButton
            icon="more_vert"
            label={t('routine_more')}
            disabled={frozen}
            onPress={() => setMenu(true)}
          />
        ) : undefined
      }
      footer={
        <BottomActionBar>
          <View style={{ flex: 1, gap: 8 }}>
            <Button
              label={t('routine_save_full')}
              busy={action.busy || preparing}
              disabled={frozen || !!latest}
              accessibilityHint={
                !valid
                  ? t(!draft.title.trim() ? 'routine_title_error' : 'routine_required_steps_days')
                  : undefined
              }
              onPress={() => void save()}
            />
          </View>
        </BottomActionBar>
      }
    >
      <CommandRecovery action={action} />
      {!!readError && <ActionFeedback tone="danger" message={readError} />}
      {latest && !action.guarded && (
        <>
          <ActionFeedback tone="warning" message={t('p7_review_routine_stale')} />
          <Button
            label={t('routine_change_review')}
            variant="secondary"
            onPress={() => setReviewing(true)}
          />
        </>
      )}
      {!latest && action.feedback?.tone === 'danger' && !action.guarded && existing && (
        <Button label={t('routine_reload')} variant="secondary" onPress={reload} />
      )}
      <View
        collapsable={false}
        style={{ gap: 12 }}
        pointerEvents={frozen ? 'none' : 'auto'}
        accessibilityElementsHidden={frozen}
        importantForAccessibility={frozen ? 'no-hide-descendants' : 'auto'}
      >
        <Field
          composer
          label={t('m_7e8cd2056da7')}
          placeholder={t('routine_title_example')}
          required
          inputRef={titleRef}
          value={draft.title}
          maxLength={200}
          multiline
          compactMultiline
          submitBehavior="blurAndSubmit"
          enterKeyHint="done"
          autoFocus={!plan}
          editable={!frozen}
          error={attempted && !draft.title.trim() ? t('routine_title_error') : undefined}
          onChangeText={(title) => setDraft((current) => ({ ...current, title }))}
        />
        <RoutinePresetField
          value={builder.presentationPreset}
          disabled={frozen}
          onChange={(presentationPreset) =>
            setBuilder((current) => ({ ...current, presentationPreset }))
          }
        />
        {!existing && preview.data?.nextDate && (
          <Copy muted size={14}>
            {t('p7_routine_next_date', {
              date: formatDate(new Date(preview.data.nextDate + 'T12:00:00').getTime()),
            })}
          </Copy>
        )}
        {existing?.authoringMode === 'Shared' && (
          <Copy muted size={14}>
            {t('routine_independent_notice')}
          </Copy>
        )}
        <RoutineBuilderFields
          value={builder}
          disabled={frozen}
          onChange={setBuilder}
          initialDay={initialDay}
        />
        {attempted && !validRoutineDays(payload.days) && (
          <ActionFeedback tone="danger" message={t('routine_required_steps_days')} />
        )}
        <RoutineTimingField
          value={{
            startsOn,
            alarmAtMs: draft.alarmAtMs,
            mode: draft.mode,
            sound: draft.sound,
            vibration: draft.vibration,
          }}
          existing={!!existing}
          disabled={frozen}
          onChange={({ startsOn, ...timing }) => {
            setStartsOn(startsOn);
            setDraft((current) => ({ ...current, ...timing }));
          }}
        />
        <Disclosure title={t('routine_more_settings')}>
          <ConnectedGroup>
            <ListPicker
              value={draft.listId ?? null}
              disabled={frozen}
              onChange={(listId) => setDraft((current) => ({ ...current, listId }))}
            />
          </ConnectedGroup>
          <Field
            label={t('m_8a7525b1492f')}
            inputRef={notesRef}
            value={draft.notes}
            maxLength={10000}
            multiline
            editable={!frozen}
            onChangeText={(notes) => setDraft((current) => ({ ...current, notes }))}
          />
          <Copy muted size={14}>
            {t('routine_generic_hint')}
          </Copy>
        </Disclosure>
        {existing && (
          <RoutineChangeReview
            plan={existing}
            draft={payload}
            listName={lists.data?.find((list) => list.id === payload.listId)?.name}
          />
        )}
        {!!removedChecks && (
          <ActionFeedback
            tone="warning"
            message={t('routine_checks_removed', { count: removedChecks })}
          />
        )}
        {preview.data?.nextAlertMs != null && !noAlert && (
          <Copy muted size={14}>
            {t('routine_next_prompt', { time: formatTime(preview.data.nextAlertMs) })}
          </Copy>
        )}
        {!!preview.error && <ActionFeedback tone="warning" message={t('routine_load_error')} />}
        {draft.mode === 'Notification' &&
          caps.data &&
          (!caps.data.notifications || !caps.data.routineChannelEnabled) && (
            <ActionFeedback tone="warning" message={t('routine_notification_warning')} />
          )}
      </View>
      <RoutineActions
        target={menu && existing ? { id: existing.id } : null}
        onClose={() => setMenu(false)}
        onRemoved={() => setSaved(true)}
      />
      <Sheet
        purpose="form"
        title={t('routine_change_review')}
        visible={reviewing && !!latest}
        onClose={() => setReviewing(false)}
      >
        {latest && (
          <>
            <Copy>{t('p7_routine_overwrite_hint')}</Copy>
            <Copy heading>{t('p7_latest_routine')}</Copy>
            <RoutineChangeReview
              plan={existing!}
              draft={latest}
              listName={lists.data?.find((list) => list.id === latest.listId)?.name}
              initial
            />
            <Copy heading>{t('p7_your_routine_draft')}</Copy>
            <RoutineChangeReview
              plan={latest}
              draft={payload}
              listName={lists.data?.find((list) => list.id === payload.listId)?.name}
              initial
            />
            <Button
              label={t('p7_keep_routine_overwrite')}
              onPress={() => {
                setLoadedPlan(latest);
                action.clearFeedback();
                setReviewing(false);
              }}
            />
            <Button
              label={t('routine_load_latest')}
              variant="secondary"
              onPress={() => {
                setReviewing(false);
                reload();
              }}
            />
          </>
        )}
      </Sheet>
    </RouteSheet>
  );
}
