import {
  contained,
  containedLayout,
  ContainedButton,
  ContainedIcon,
  ContainedText,
  TextWidthProbe,
  useContainedColors,
  useTextWidths,
} from './contained-style';
import { rootLabelWidths } from '../domain/navigation-fit';
import { launcherDraft } from '../domain/launcher-draft';
import { blendColors } from './colors';
import { queryRefresh } from '../domain/query-refresh';
import { errorText, t, live, describeMessage, renderMessage } from '../localization';
import { useLocalizedState, useLocale, useTranslation } from '../localization/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useIsFocused, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  View,
  useWindowDimensions,
  type ViewProps,
} from 'react-native';
import { requireNativeView } from 'expo';
import {
  destinationRoute,
  dockViewportId,
  originParams,
  peerDestination,
  peerRoot,
  readRootSnapshot,
  rootRoute,
  type secondaryOriginRoute,
  type DestinationOrigin,
  type RootDestination,
  type PeerDestination,
  type HistoryView,
} from '../domain/navigation';
import { CapturedOperation } from '../domain/operation';
import {
  ActionFeedback,
  ActionPair,
  Button,
  Choice,
  ConnectedGroup,
  DelayedProgress,
  Field,
  Icon,
  IconButton,
  QueryState,
  SettingRow,
  Sheet,
  Snackbar,
} from './components';
import { dismissNotice, notify, useNotice, type Notice } from './feedback';
import { apply, CommandError, engine, nativeAvailable } from './native';
import type {
  Command,
  CommandResult,
  ListRecord,
  Occurrence,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  commandFeedback,
  recoveryPresentation,
  restoreDeleted,
  type Tone,
} from '../domain/actions';
import { useAppearanceHold, useFontScaleOverride } from './theme';
import { rememberConfirmationFocus } from './confirmation-state';
import { useModalReturnFocus } from './route-focus';
import { useReducedMotion } from './motion';
import { SheetPresence } from './sheet-presence';
import { useAppearanceConfirmation } from './confirmation';

export function returnToOrigin(destination: DestinationOrigin) {
  Keyboard.dismiss();
  router.dismissTo(
    destination.kind === 'list' || destination.kind === 'repeats'
      ? destinationRoute(destination)
      : rootRoute(destination),
  );
}
export function goBack(
  origin: DestinationOrigin,
  fallback?: ReturnType<typeof secondaryOriginRoute>,
) {
  Keyboard.dismiss();
  if (router.canGoBack()) router.back();
  else router.replace(fallback ?? destinationRoute(origin));
}

/** Navigation resolves mounted transient state before changing a root or origin. */
export function useDestinationNavigation(
  destination: DestinationOrigin,
  beforeBack?: () => boolean,
  guarded = false,
  secondaryOrigin?: DestinationOrigin,
  secondaryFallback?: ReturnType<typeof secondaryOriginRoute>,
) {
  const navigation = useNavigation();
  const back = useCallback(() => {
    if (!navigation.isFocused()) return false;
    if (guarded) return true;
    if (Keyboard.isVisible()) {
      Keyboard.dismiss();
      return true;
    }
    if (beforeBack?.()) return true;
    if (destination.kind === 'list' || destination.kind === 'repeats' || secondaryOrigin) {
      goBack(secondaryOrigin ?? { kind: 'lists' }, secondaryFallback);
      return true;
    }
    if (destination.kind !== 'agenda') {
      router.navigate('/');
      return true;
    }
    return false;
  }, [navigation, destination, beforeBack, guarded, secondaryOrigin, secondaryFallback]);
  const backHandler = useRef(back);
  useLayoutEffect(() => {
    backHandler.current = back;
  }, [back]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () =>
        backHandler.current(),
      );
      return () => subscription.remove();
    }, []),
  );
  return back;
}

const rootEntries = live(
  () =>
    [
      { kind: 'agenda', label: t('m_0fdf485f5bfd'), icon: 'event' },
      { kind: 'lists', label: t('m_308d5a0903f2'), icon: 'folder' },
      { kind: 'history', label: t('ui_history'), icon: 'history' },
    ] as const,
);

const dockTop = 4;
const dockBottom = 8;
// Enabled at P7 closure; matched warm-input optimization and verification remain pending.
const enableDockContinuation = true;
const DockContinuation =
  enableDockContinuation && Platform.OS === 'android'
    ? requireNativeView<
        ViewProps & { canvasColor: string; controlTop: number; viewportId: string }
      >('RemiloDockContinuation')
    : null;

export function RootNavigation({
  destination,
  disabled = false,
  atRoot = true,
  dockReady,
  isGuarded,
  onChoose,
  creation,
}: {
  destination: RootDestination['kind'];
  disabled?: boolean;
  atRoot?: boolean;
  dockReady: boolean;
  isGuarded?: () => boolean;
  onChoose?: (kind: RootDestination['kind']) => void;
  creation?: { bindTrigger: (node: View | null) => void; onPress: () => void };
}) {
  'use no memo';
  const t = useTranslation();
  const colors = useContainedColors();
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const focused = useIsFocused();
  const navigation = useNavigation();
  const [available, setAvailable] = useState(0);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<PeerDestination | null>(null);
  const labels = rootEntries.map((entry) => entry.label);
  const key = JSON.stringify([fontScale, scale, labels]);
  const { widths, report } = useTextWidths(key, labels.length);
  const { control, dockHeight, dockGap, dockPadding, gutter } = containedLayout;
  const dock = contained.dock;
  const elevation = (colors.dark ? dock.dark : dock.light).elevation;
  const outline = colors.dark
    ? blendColors(colors.surface, '#ffffff', dock.dark.outlineWhiteFraction)
    : blendColors(colors.surface, colors.ink, dock.light.outlineInkFraction);
  const labelWidths = rootLabelWidths(available, widths);
  const compact = open || !labelWidths;
  const trigger = useRef<View>(null);
  const blocked = () => !navigation.isFocused() || disabled || !!isGuarded?.();
  const add = useRef(creation);
  const canAdd = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    add.current = creation;
    canAdd.current = () => !blocked() && !open && !!creation;
  });
  useLayoutEffect(() => {
    if (!focused || !dockReady) return;
    return launcherDraft.attach({
      available: () => canAdd.current(),
      open: () => add.current?.onPress(),
    });
  }, [focused, destination, dockReady]);
  const selectedPeer = peerDestination(destination);
  const current = rootEntries.find((entry) => entry.kind === selectedPeer)!;
  const glyph = (entry: (typeof rootEntries)[number], color: string) =>
    entry.icon === 'history' ? (
      <Icon name="history" size={contained.icon.dock} color={color} />
    ) : (
      <ContainedIcon name={entry.icon} size={contained.icon.dock} color={color} />
    );
  const choose = (entry: (typeof rootEntries)[number]) => {
    if (blocked()) return;
    setOpen(false);
    if (entry.kind === selectedPeer && atRoot) return;
    Keyboard.dismiss();
    const next = peerRoot(
      entry.kind,
      readRootSnapshot<HistoryView>('history:last-view', 'completed'),
    );
    if (onChoose) onChoose(next);
    else router.dismissTo(rootRoute({ kind: next }));
  };
  useFocusEffect(useCallback(() => () => setOpen(false), []));
  return (
    <View
      onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
      style={{
        paddingHorizontal: gutter,
        paddingTop: dockTop,
        paddingBottom: dockBottom,
        flexDirection: 'row',
        alignItems: 'center',
        gap: dockGap,
      }}
    >
      {DockContinuation && focused && atRoot && creation && !disabled && !open && (
        <DockContinuation
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          canvasColor={colors.background}
          controlTop={dockTop}
          viewportId={dockViewportId(destination)}
          style={{ position: 'absolute', top: 0, bottom: dockBottom, left: 0, right: 0 }}
        />
      )}
      <TextWidthProbe
        key={key}
        samples={labels.map((text) => ({ text, role: 'dock' }))}
        onMeasure={report}
      />
      <View
        style={{
          flex: 1,
          backgroundColor: colors.surface,
          minHeight: dockHeight,
          borderRadius: dock.radius,
          borderWidth: dock.outlineWidth,
          borderColor: outline,
          padding: dockPadding - dock.outlineWidth,
          justifyContent: 'center',
          elevation,
        }}
      >
        {compact ? (
          <ContainedButton
            ref={trigger}
            accessibilityLabel={t('m_7db3267db972') + current.label + t('m_0116645de849')}
            accessibilityState={{ expanded: open, disabled }}
            disabled={disabled}
            onPress={() => {
              if (blocked()) return;
              Keyboard.dismiss();
              setOpen(true);
            }}
            style={{
              flexDirection: 'row',
              gap: 8,
              paddingHorizontal: 10,
              backgroundColor: colors.track,
            }}
          >
            {glyph(current, colors.selectedInk)}
            <ContainedText role="dock" style={{ flex: 1, color: colors.ink }}>
              {current.label}
            </ContainedText>
            <ContainedIcon name="chevron_right" size={18} color={colors.muted} />
          </ContainedButton>
        ) : (
          <View accessibilityRole="tablist" style={{ flexDirection: 'row' }}>
            {rootEntries.map((entry, index) => {
              const selected = selectedPeer === entry.kind;
              return (
                <Pressable
                  key={entry.kind}
                  ref={selected ? trigger : undefined}
                  accessibilityRole="tab"
                  accessibilityLabel={entry.label}
                  aria-selected={selected}
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => choose(entry)}
                  onFocus={() => setFocus(entry.kind)}
                  onBlur={() => setFocus(null)}
                  style={({ pressed }) => ({
                    flexGrow: 1,
                    flexBasis: labelWidths[index] ?? control,
                    minWidth: labelWidths[index] ?? control,
                    minHeight: control,
                    padding: 3,
                    borderRadius: 28,
                    borderWidth: 2,
                    borderColor: focus === entry.kind ? colors.focus : 'transparent',
                    gap: 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: disabled
                      ? colors.disabledSurface
                      : pressed
                        ? selected
                          ? colors.trackPressed
                          : colors.tonalPressed
                        : selected
                          ? colors.track
                          : 'transparent',
                  })}
                >
                  {({ pressed }) => {
                    const color = disabled
                      ? colors.disabledInk
                      : selected
                        ? colors.selectedInk
                        : colors.ink;
                    return (
                      <>
                        {glyph(entry, color)}
                        <ContainedText
                          role="dock"
                          style={{
                            textAlign: 'center',
                            color:
                              pressed && selected && !disabled
                                ? colors.tonalPressedInk.accent
                                : color,
                          }}
                        >
                          {entry.label}
                        </ContainedText>
                      </>
                    );
                  }}
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      {creation ? (
        <ContainedButton
          primary
          ref={(node) => creation.bindTrigger(node)}
          accessibilityLabel={t('m_cd566803bf39')}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => {
            if (!blocked()) creation.onPress();
          }}
          style={{ width: dockHeight, height: dockHeight, elevation }}
        >
          <ContainedIcon
            name="add"
            color={disabled ? colors.disabledInk : colors.accentInk}
            size={contained.icon.action}
          />
        </ContainedButton>
      ) : (
        <View
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          style={{ width: dockHeight }}
        />
      )}
      <Sheet
        purpose="picker"
        title={t('m_a8aa078b7ea6')}
        visible={open}
        onClose={() => setOpen(false)}
        returnFocusRef={trigger}
        returnFocusWhen={() => focused}
      >
        <ConnectedGroup radioGroup>
          {rootEntries.map((entry) => (
            <Choice
              key={entry.kind}
              icon={entry.icon}
              label={entry.label}
              selected={entry.kind === selectedPeer}
              disabled={disabled}
              onPress={() => choose(entry)}
            />
          ))}
        </ConnectedGroup>
      </Sheet>
    </View>
  );
}

export type CapturedJob = {
  command: Command;
  success: string;
  successMessage?: import('../localization').LocalizedMessage;
  item?: Occurrence;
};
export function useCapturedCommand(
  onApplied?: (job: CapturedJob, result: CommandResult) => string | false | void,
) {
  const focused = useIsFocused();
  const client = useQueryClient(),
    applied = useRef(onApplied);
  useEffect(() => {
    applied.current = onApplied;
  }, [onApplied]);
  const [operation] = useState(
    () =>
      new CapturedOperation<CapturedJob, CommandResult>(
        (job) => apply(job.command),
        (error) => error instanceof CommandError,
      ),
  );
  const running = useRef(false),
    [busy, setBusy] = useState(false),
    [guarded, setGuarded] = useState(false);
  const confirm = useAppearanceConfirmation(busy || guarded);
  useAppearanceHold(focused && (busy || guarded));
  const [feedback, setFeedback] = useLocalizedState<{
    message: string;
    tone: Tone;
    field?: string;
  }>();
  usePreventRemove(busy || guarded, () => confirm(t('m_62b815b59b7a'), t('m_c4f0744f25b1')));
  const execute = async (job: CapturedJob) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setGuarded(true);
    setFeedback(undefined);
    const captured = operation.captured ?? {
      ...job,
      successMessage: job.successMessage ?? describeMessage(job.success),
    };
    try {
      const result = await operation.run(captured);
      const presented = {
        ...captured,
        success: captured.successMessage
          ? renderMessage(captured.successMessage)
          : captured.success,
      };
      const success = applied.current?.(presented, result);
      const feedback = commandFeedback(
        result,
        typeof success === 'string' ? success : presented.success,
      );
      // A caller showing a snackbar owns confirmed success; recovery stays here.
      setFeedback(success === false && feedback.tone === 'success' ? undefined : feedback);
    } catch (error) {
      setFeedback({
        message: errorText(error, t('m_a91088bd04e9')),
        tone: 'danger',
        field: error instanceof CommandError ? error.field : undefined,
      });
    } finally {
      running.current = false;
      setBusy(false);
      setGuarded(operation.pending);
      queryRefresh(client).request();
    }
  };
  return {
    busy,
    guarded,
    feedback,
    clearFeedback: useCallback(() => setFeedback(undefined), [setFeedback]),
    recovery: recoveryPresentation(operation.captured?.command.kind),
    execute,
    isGuarded: () => running.current || operation.pending,
    retry: () => {
      if (operation.captured) void execute(operation.captured);
    },
  };
}
export function CommandRecovery({ action }: { action: ReturnType<typeof useCapturedCommand> }) {
  'use no memo';
  useLocale();
  if (action.busy)
    return (
      <DelayedProgress>
        <ActionFeedback loading message={action.recovery.progress} />
      </DelayedProgress>
    );
  return (
    <>
      <ActionFeedback
        message={action.guarded ? action.recovery.message : action.feedback?.message}
        tone={action.guarded ? 'warning' : action.feedback?.tone}
      />
      {action.guarded && <Button label={action.recovery.retry} onPress={action.retry} />}
    </>
  );
}

function trashNotice(item: Occurrence, result: CommandResult): Omit<Notice, 'id'> {
  const deleted = result.occurrence;
  return {
    message: t('m_2d65f262cc64'),
    ...(deleted?.id === item.id && deleted.deleted
      ? {
          action: {
            label: t('m_a8283ade3185'),
            undoDelete: {
              id: item.id,
              revision: deleted.revision,
              operationId: engine().createOperationId(),
            },
          },
        }
      : {}),
  };
}

export function notifyTrash(item: Occurrence, result: CommandResult) {
  notify(trashNotice(item, result));
}

/** Late replies keep their feedback and exact Undo identity with the invoking destination. */
export function useOwnedNotice() {
  const navigation = useNavigation();
  const pending = useRef<Omit<Notice, 'id'> | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!pending.current) return;
      notify(pending.current);
      pending.current = null;
    }, []),
  );
  return (notice: Omit<Notice, 'id'>) => {
    if (navigation.isFocused()) notify(notice);
    else pending.current = notice;
  };
}

export function useOwnedTrashNotice() {
  const offer = useOwnedNotice();
  return (item: Occurrence, result: CommandResult) => offer(trashNotice(item, result));
}
export async function activateNotice(notice: Notice) {
  const routine = notice.action?.undoRoutineTrash;
  if (routine) {
    try {
      const result = await apply({
        kind: 'RestoreRoutine',
        routineId: routine.id,
        expectedRevision: routine.revision,
        operationId: routine.operationId,
      });
      notify(commandFeedback(result, t('routine_restored')));
    } catch (error) {
      notify({
        message: errorText(error, t('m_ef261ab8a0a9')),
        persistent: true,
        action: notice.action,
      });
    }
    return;
  }
  const captured = notice.action?.undoDelete;
  if (captured) {
    try {
      const latest = await engine().getOccurrence(captured.id),
        command = restoreDeleted(latest, captured.revision, captured.operationId);
      if (!command) {
        notify({
          message: latest && !latest.deleted ? t('m_f11ed17e461d') : t('m_a3d6a3145b85'),
          persistent: true,
        });
        return;
      }
      const result = await apply(command),
        feedback = commandFeedback(result, t('m_2e1b7053c150'));
      notify({ ...feedback, persistent: feedback.tone !== 'success' });
    } catch (error) {
      notify({
        message: errorText(error, t('m_ef261ab8a0a9')),
        persistent: true,
        action: notice.action,
      });
    }
    return;
  }
  if (notice.action?.alarmCheck)
    router.push({ pathname: '/alarm-check', params: notice.action.alarmCheck });
  else if (notice.action?.routineSession)
    router.push({ pathname: '/routine-session', params: notice.action.routineSession });
  else if (notice.action?.occurrenceId)
    router.navigate({
      pathname: '/reminder/[id]',
      params: { ...notice.action.origin, id: notice.action.occurrenceId },
    });
  else if (notice.action?.segmentId)
    router.navigate({
      pathname: '/series/[id]',
      params: { ...notice.action.origin, id: notice.action.segmentId },
    });
  dismissNotice(notice.id);
}
export function RootNotice({
  disabled = false,
  currentReminderId,
}: { disabled?: boolean; currentReminderId?: string } = {}) {
  'use no memo';
  useLocale();
  const focused = useIsFocused();
  const notice = useNotice(focused),
    client = useQueryClient();
  const redundant =
    !!notice &&
    !!currentReminderId &&
    (notice.scheduledOccurrenceId === currentReminderId ||
      notice.action?.occurrenceId === currentReminderId) &&
    !notice.action?.undoDelete &&
    !notice.action?.undoRoutineTrash &&
    !notice.action?.alarmCheck &&
    !notice.persistent;
  useEffect(() => {
    if (focused && redundant && notice) dismissNotice(notice.id);
  }, [notice, focused, redundant]);
  if (!notice || !focused || redundant) return null;
  return (
    <Snackbar
      key={notice.id}
      message={notice.message}
      action={notice.action?.label}
      persistent={notice.persistent || disabled}
      actionDisabled={disabled}
      onAction={() => {
        if (!disabled)
          void activateNotice(notice).finally(() => {
            queryRefresh(client).request();
          });
      }}
      onClose={() => dismissNotice(notice.id)}
    />
  );
}

export function RootMore({
  origin,
  disabled = false,
  extra,
  listActions,
}: {
  origin: DestinationOrigin;
  disabled?: boolean;
  extra?: ReactNode;
  listActions?: { renaming: boolean; rename: () => void; remove: () => void };
}) {
  'use no memo';
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const trigger = useRef<View>(null);
  useModalReturnFocus(
    open || !!listActions?.renaming,
    trigger,
    () => !disabled,
    useReducedMotion(),
  );
  const close = () => {
    Keyboard.dismiss();
    setOpen(false);
  };
  const record = (view: 'completed' | 'deleted') => {
    close();
    router.push({ pathname: '/records', params: { view, ...originParams(origin) } });
  };
  return (
    <>
      <IconButton
        buttonRef={trigger}
        icon="more_vert"
        label={t('m_74250745fec3')}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
      />
      <Sheet purpose="commands" title={t('m_d47d7cb0e4f8')} visible={open} onClose={close}>
        <ConnectedGroup>
          {origin.kind === 'list' && (
            <SettingRow
              intent="navigation"
              label={t('m_d028225196e8')}
              icon="check_circle"
              onPress={() => record('completed')}
            />
          )}
          {origin.kind === 'list' && (
            <SettingRow
              intent="navigation"
              label={t('m_3001960cedfb')}
              icon="delete"
              onPress={() => record('deleted')}
            />
          )}
          {extra}
          {listActions && (
            <SettingRow
              intent="navigation"
              label={t('m_e01205cfdbd9')}
              icon="edit"
              onPress={() => {
                close();
                listActions.rename();
              }}
            />
          )}
          {listActions && (
            <SettingRow
              intent="action"
              label={t('m_669f24b0f91d')}
              icon="delete"
              onPress={() => {
                close();
                rememberConfirmationFocus(trigger.current);
                listActions.remove();
              }}
            />
          )}
          {origin.kind === 'lists' && (
            <SettingRow
              intent="navigation"
              label={t('m_ab81e9366bfe')}
              icon="edit"
              onPress={() => {
                close();
                router.push({ pathname: '/lists/manage', params: originParams(origin) });
              }}
            />
          )}
          <SettingRow
            intent="navigation"
            label={t('m_74a883a037bc')}
            icon="settings"
            onPress={() => {
              close();
              router.push({ pathname: '/settings', params: originParams(origin) });
            }}
          />
        </ConnectedGroup>
      </Sheet>
    </>
  );
}

export function ListNameSheet({
  visible,
  list,
  onSaved,
  onClose,
  onGuardChange,
}: {
  visible: boolean;
  list?: ListRecord;
  onSaved: (id: string) => void;
  onClose: () => void;
  onGuardChange?: (guarded: boolean) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const navigation = useNavigation();
  const [name, setName] = useState(list?.name ?? '');
  const [attempted, setAttempted] = useState(false);
  const pendingSave = useRef<string | null>(null);
  const saveCallback = useRef(onSaved);
  useLayoutEffect(() => {
    saveCallback.current = onSaved;
  }, [onSaved]);
  useFocusEffect(
    useCallback(() => {
      const id = pendingSave.current;
      if (id === null) return;
      pendingSave.current = null;
      saveCallback.current(id);
    }, []),
  );
  const action = useCapturedCommand((_job, result) => {
    if (!result.list) return;
    if (navigation.isFocused()) saveCallback.current(result.list.id);
    else pendingSave.current = result.list.id;
  });
  useEffect(() => {
    onGuardChange?.(action.guarded);
    return () => onGuardChange?.(false);
  }, [action.guarded, onGuardChange]);
  const save = () => {
    if (action.isGuarded()) return;
    setAttempted(true);
    if (!name.trim()) return;
    void action.execute({
      command: list
        ? {
            kind: 'RenameList',
            listId: list.id,
            name: name.trim(),
            expectedRevision: list.revision,
            operationId: engine().createOperationId(),
          }
        : { kind: 'CreateList', name: name.trim(), operationId: engine().createOperationId() },
      success: t('m_55ee3c356753'),
    });
  };
  const title = list ? t('m_e01205cfdbd9') : t('m_4408d1a48e1e');
  return (
    <Sheet
      purpose="form"
      title={title}
      visible={visible}
      onClose={() => {
        if (!action.isGuarded()) onClose();
      }}
      footer={
        <View style={{ padding: 16, gap: 8 }}>
          <ActionFeedback
            message={
              action.guarded && !action.busy
                ? action.recovery.message
                : action.feedback?.field === 'name'
                  ? undefined
                  : action.feedback?.message
            }
            tone={action.guarded ? 'warning' : action.feedback?.tone}
          />
          <ActionPair primaryLast>
            <Button
              label={t('m_19766ed6ccb2')}
              variant="outlined"
              disabled={action.guarded}
              onPress={onClose}
            />

            <Button
              label={
                action.busy ? t('m_23e39291d613') : action.guarded ? t('m_71fdfa790e50') : title
              }
              disabled={action.busy || !name.trim()}
              onPress={action.guarded ? action.retry : save}
            />
          </ActionPair>
        </View>
      }
    >
      <Field
        label={t('m_6c1247b5b904')}
        autoFocus
        value={name}
        onChangeText={(value) => {
          setName(value);
          if (action.feedback?.field === 'name') action.clearFeedback();
        }}
        returnKeyType="done"
        onSubmitEditing={save}
        maxLength={60}
        editable={!action.guarded}
        error={
          action.guarded
            ? undefined
            : attempted && !name.trim()
              ? t('m_6c19d5fa9c5e')
              : action.feedback?.field === 'name'
                ? action.feedback.message
                : undefined
        }
      />
    </Sheet>
  );
}

export function ListPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const focused = useIsFocused();
  const query = useQuery({
    queryKey: ['lists'],
    queryFn: () => engine().queryLists(),
    enabled: nativeAvailable && focused,
  });
  const [open, setOpen] = useState(false),
    [create, setCreate] = useState(false);
  const listTrigger = useRef<View>(null);
  const createTrigger = useRef<View>(null);
  useModalReturnFocus(create, createTrigger, () => open, useReducedMotion());

  return (
    <>
      <SettingRow
        buttonRef={listTrigger}
        intent="picker"
        label={t('m_6f202f54a7b2')}
        icon="checklist"
        value={
          value === null
            ? t('m_eacd31d849f9')
            : (query.data?.find((list) => list.id === value)?.name ?? t('m_e7f6d340d947'))
        }
        onPress={() => setOpen(true)}
        disabled={disabled}
      />
      <Sheet
        purpose="picker"
        title={t('m_91392cf35939')}
        visible={open}
        returnFocusRef={listTrigger}
        returnFocusWhen={() => !disabled}
        onClose={() => setOpen(false)}
      >
        <ConnectedGroup radioGroup>
          <Choice
            icon="block"
            label={t('m_eacd31d849f9')}
            selected={value === null}
            onPress={() => {
              onChange(null);
              setOpen(false);
            }}
          />
          {query.data?.map((list) => (
            <Choice
              icon="checklist"
              key={list.id}
              label={list.name}
              selected={value === list.id}
              onPress={() => {
                onChange(list.id);
                setOpen(false);
              }}
            />
          ))}
        </ConnectedGroup>
        <QueryState
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
        />
        <Button
          buttonRef={createTrigger}
          label={t('m_3fb9aa9bdbb5')}
          icon="add"
          variant="secondary"
          onPress={() => setCreate(true)}
        />
        <SheetPresence>
          {create && (
            <ListNameSheet
              visible
              onClose={() => setCreate(false)}
              onSaved={(id) => {
                onChange(id);
                setCreate(false);
                setOpen(false);
              }}
            />
          )}
        </SheetPresence>
      </Sheet>
    </>
  );
}
