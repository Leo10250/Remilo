import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { View } from 'react-native';
import { useTranslation } from '../localization/react';
import { CommandRecovery, useCapturedCommand, useOwnedNotice } from './navigation';
import { engine, nativeAvailable } from './native';
import { ConnectedGroup, QueryState, SettingRow, Sheet } from './components';
import { routineDayEnded } from '../domain/routine-focus';
import { useAppearanceConfirmation } from './confirmation';
import { useChildRouteReturnFocus } from './route-focus';
import { WidgetSetupRow } from './widget-setup';

export type RoutineActionTarget = { id: string; date?: string };
/** Mounted by each origin. Opening/closing changes no route or underlying scroll state. */
export function RoutineActions({
  target,
  onClose,
  onRemoved,
  onCorrect,
  onHistory,
  showOpenToday = true,
  returnFocusRef,
}: {
  target: RoutineActionTarget | null;
  onClose: () => void;
  onRemoved?: () => void;
  onCorrect?: () => void;
  onHistory?: () => void;
  showOpenToday?: boolean;
  returnFocusRef?: RefObject<View | null>;
}) {
  const t = useTranslation();
  const focused = useIsFocused();
  const confirm = useAppearanceConfirmation();
  const fallbackTrigger = useRef<View>(null);
  const restoreMenu = useChildRouteReturnFocus(returnFocusRef ?? fallbackTrigger);
  const [now, setNow] = useState(Date.now);
  const plans = useQuery({
    queryKey: ['routines'],
    queryFn: () => engine().queryRoutines(),
    enabled: nativeAvailable && focused && !!target,
  });
  const session = useQuery({
    queryKey: ['routine-menu-session', target?.id, target?.date],
    queryFn: () => engine().getRoutineSession(target!.id, target?.date ?? null),
    enabled: nativeAvailable && focused && !!target,
  });
  const plan = plans.data?.find((p) => p.id === target?.id),
    day = session.data;
  const deadline = day?.endsAtMs;
  useEffect(() => {
    if (!focused || !target || deadline === undefined) return;
    const remaining = deadline - Date.now();
    if (remaining > 172800000) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, remaining) + 20);
    return () => clearTimeout(timer);
  }, [focused, target, deadline]);
  const offerNotice = useOwnedNotice();
  const action = useCapturedCommand((job, result) => {
    if (job.command.kind === 'TrashRoutine' && result.routine) {
      offerNotice({
        message: t('routine_trashed'),
        action: {
          label: t('routine_undo'),
          undoRoutineTrash: {
            id: result.routine.id,
            revision: result.routine.revision,
            operationId: engine().createOperationId(),
          },
        },
      });
      onClose();
      onRemoved?.();
      return false;
    }
  });
  const close = () => {
    if (!action.isGuarded()) onClose();
  };
  const navigate = (task: () => void, child = false) => {
    if (action.isGuarded()) return;
    if (child) restoreMenu();
    close();
    task();
  };
  const mutate = (kind: 'TrashRoutine' | 'PauseRoutine' | 'ResumeRoutine') => {
    if (!plan || action.isGuarded()) return;
    const request = {
      command: {
        kind,
        routineId: plan.id,
        expectedRevision: plan.revision,
        operationId: engine().createOperationId(),
      },
      success: t(
        kind === 'TrashRoutine'
          ? 'routine_trashed'
          : kind === 'PauseRoutine'
            ? 'routine_paused'
            : 'p8_routine_resumed',
      ),
    };
    if (kind === 'TrashRoutine') {
      confirm(t('p8_trash_routine_title', { name: plan.title }), t('routine_trash_hint'), [
        { text: t('m_19766ed6ccb2'), style: 'cancel' },
        {
          text: t('m_9adcdf33dce1'),
          style: 'neutral',
          onPress: () => void action.execute(request),
        },
      ]);
    } else void action.execute(request);
  };
  return (
    <>
      <Sheet
        purpose="commands"
        title={plan?.title ?? t('routine_more')}
        visible={!!target}
        onClose={close}
        returnFocusRef={returnFocusRef}
        returnFocusWhen={() => focused}
      >
        <QueryState
          loading={plans.isLoading && !!target}
          error={plan ? undefined : plans.error}
          empty={!!target && !plans.isLoading && !plan}
          emptyMessage={t('routine_load_error')}
          onRetry={() => void plans.refetch()}
        />
        <CommandRecovery action={action} />
        <ConnectedGroup>
          {showOpenToday && (
            <SettingRow
              intent="navigation"
              icon="event"
              label={t('routine_open_today')}
              disabled={action.guarded || !plan}
              onPress={() =>
                navigate(
                  () => router.push({ pathname: '/routine-session', params: { id: target!.id } }),
                  true,
                )
              }
            />
          )}
          <SettingRow
            intent="navigation"
            label={t('routine_edit')}
            icon="edit"
            disabled={action.guarded || !plan}
            onPress={() =>
              navigate(
                () => router.push({ pathname: '/routine-edit', params: { routineId: target!.id } }),
                true,
              )
            }
          />
          <WidgetSetupRow
            routineId={target?.id}
            disabled={action.guarded || !plan}
            onOpen={close}
          />
          <SettingRow
            intent="navigation"
            label={t('routine_duplicate')}
            icon="content_copy"
            disabled={action.guarded || !plan}
            onPress={() =>
              navigate(
                () =>
                  router.push({ pathname: '/routine-edit', params: { copyRoutine: target!.id } }),
                true,
              )
            }
          />
          {onHistory && (
            <SettingRow
              intent="navigation"
              label={t('routine_history')}
              icon="history"
              disabled={action.guarded}
              onPress={() => navigate(onHistory)}
            />
          )}
          {day?.occurrenceId &&
            !session.isFetching &&
            day.totalCount > 0 &&
            !routineDayEnded(day, now) &&
            !day.skipped &&
            !day.completed &&
            !day.deleted && (
              <SettingRow
                intent="action"
                label={t('routine_skip')}
                icon="block"
                disabled={action.guarded}
                onPress={() => {
                  if (action.isGuarded() || routineDayEnded(day, Date.now())) return;
                  void action.execute({
                    command: {
                      kind: 'SkipRoutineDay',
                      occurrenceId: day.occurrenceId!,
                      date: day.date,
                      expectedRevision: day.revision,
                      operationId: engine().createOperationId(),
                    },
                    success: t('routine_skipped_saved'),
                  });
                }}
              />
            )}
          {onCorrect &&
            day &&
            !day.deleted &&
            day.steps.length > 0 &&
            routineDayEnded(day, now) && (
              <SettingRow
                intent="navigation"
                label={t('routine_correct_checkmarks')}
                icon="edit"
                disabled={action.guarded}
                onPress={() => navigate(onCorrect)}
              />
            )}
        </ConnectedGroup>
        <ConnectedGroup title={t('p8_whole_routine')}>
          {plan && (
            <SettingRow
              intent="action"
              label={t(plan.state === 'Paused' ? 'routine_resume' : 'routine_pause')}
              icon={plan.state === 'Paused' ? 'play_arrow' : 'pause'}
              disabled={action.guarded}
              onPress={() => mutate(plan.state === 'Paused' ? 'ResumeRoutine' : 'PauseRoutine')}
            />
          )}
          <SettingRow
            intent="action"
            label={t('m_9adcdf33dce1')}
            icon="delete"
            description={t('routine_trash_hint')}
            disabled={action.guarded || !plan}
            onPress={() => mutate('TrashRoutine')}
          />
        </ConnectedGroup>
      </Sheet>
    </>
  );
}
