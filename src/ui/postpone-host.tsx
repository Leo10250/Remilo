import { queryRefresh } from '../domain/query-refresh';
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useQueryClient } from '@tanstack/react-query';
import { PostponeDraft, type PostponeCapture } from '../domain/postpone';
import { PostponeController, postponeHostPresentation } from '../domain/postpone-controller';
import {
  parsePostponeRequest,
  subscribePostponeLinks,
  takePostponeLink,
  type PostponeRequest,
} from '../domain/postpone-request';
import { commandFeedback, recoveryPresentation } from '../domain/actions';
import { deviceZone } from '../domain/time';
import { errorText } from '../localization';
import { useTranslation } from '../localization/react';
import { ActionFeedback, BottomActionBar, Button, Copy, Sheet } from './components';
import { engine, nativeAvailable } from './native';
import { PostponeChooser } from './postpone-chooser';
import { useAppearanceConfirmation } from './confirmation';
import { useAppearanceHold } from './theme';
import { useTimeFormatting } from './time-display';
import { useModalReturnFocus } from './route-focus';
import { useReducedMotion } from './motion';
import { SheetPresence } from './sheet-presence';
import { notify } from './feedback';

let homeController: PostponeController | undefined;
const drafts = new WeakMap<PostponeCapture, PostponeDraft>();
function draftFor(capture: PostponeCapture | null) {
  if (!capture) return undefined;
  let draft = drafts.get(capture);
  if (!draft) {
    draft = new PostponeDraft(capture, (input) => engine().resolvePostponeTime(input));
    drafts.set(capture, draft);
  }
  return draft;
}
function getPostponeController() {
  return (homeController ??= new PostponeController({
    read: async (request) => {
      const members =
        request.kind === 'Single' ? [{ occurrenceId: request.occurrenceId }] : request.members;
      const [items, settings, capabilities] = await Promise.all([
        Promise.all(members.map((member) => engine().getOccurrence(member.occurrenceId))),
        engine().getSettings(),
        request.kind === 'Group' ? engine().getCapabilities() : Promise.resolve(null),
      ]);
      return { items, settings, sessionId: capabilities?.activeSessionId };
    },
    send: (command) => engine().applyCommand(command),
    id: () => engine().createOperationId(),
    now: Date.now,
    zone: deviceZone,
  }));
}

export function refreshPostpone() {
  if (nativeAvailable) void getPostponeController().refresh();
}

export function postponeOwnsPresentation() {
  return !!homeController?.snapshot().request || !!homeController?.isGuarded();
}

/** System-link intake has one owner even before Agenda is visited. */
export function PostponeLifecycle() {
  const [controller] = useState(getPostponeController);
  const client = useQueryClient();
  useEffect(() => {
    const receive = () => {
      const event = takePostponeLink();
      if (!event) return;
      const parsed = parsePostponeRequest(event.value);
      if (parsed.kind === 'valid') controller.open(parsed.request, 'home');
      else if (parsed.kind === 'invalid') controller.invalidRequest();
    };
    const stop = subscribePostponeLinks(receive);
    receive();
    return stop;
  }, [controller]);
  useEffect(() => {
    let result = controller.snapshot().result;
    return controller.subscribe(() => {
      const next = controller.snapshot().result;
      if (next && next !== result) queryRefresh(client).request();
      result = next;
    });
  }, [controller, client]);
  return null;
}

export function usePostponeController() {
  const [controller] = useState(getPostponeController);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.snapshot,
    controller.snapshot,
  );
  const focused = useIsFocused();
  const t = useTranslation();
  const localRequestRef = useRef<PostponeRequest | null>(null);
  // The controller keeps its identity across requests. Subscribe to the guard itself
  // so navigation stays locked from submission through an uncertain reply and retry.
  const guarded = useSyncExternalStore(
    controller.subscribe,
    controller.isGuarded,
    controller.isGuarded,
  );
  const confirm = useAppearanceConfirmation(guarded);
  useAppearanceHold(focused && guarded);
  usePreventRemove(focused && guarded, () => {
    void confirm(t('m_62b815b59b7a'), t('m_c4f0744f25b1'));
  });
  return {
    controller,
    state,
    guarded,
    localRequestRef,
    open: (request: PostponeRequest, destination: 'home' | 'details') => {
      const idle = !controller.snapshot().request;
      controller.open(request, destination);
      if (idle) localRequestRef.current = controller.snapshot().request;
    },
  };
}
export function PostponeHost({
  action,
  returnFocusRef,
  destination = 'home',
  onAlarmSettings,
}: {
  action: ReturnType<typeof usePostponeController>;
  returnFocusRef?: RefObject<View | null>;
  destination?: 'home' | 'details';
  onAlarmSettings?: () => void;
}) {
  const { controller, state } = action,
    focused = useIsFocused(),
    t = useTranslation(),
    { formatTime } = useTimeFormatting();
  const draft = draftFor(state.capture);
  const presentation = postponeHostPresentation(
    state.destination,
    destination,
    focused,
    action.guarded,
  );
  const visible = presentation.visible;
  // Keep ownership across loading and keyed chooser replacements. Queued and
  // externally opened requests must never borrow a previous local trigger.
  const { localRequestRef } = action;
  useModalReturnFocus(
    visible && !!state.request,
    returnFocusRef,
    () => !!localRequestRef.current && !controller.snapshot().request,
    useReducedMotion(),
  );
  useEffect(() => {
    if (!focused || (state.request && (!visible || localRequestRef.current !== state.request)))
      localRequestRef.current = null;
  }, [focused, visible, localRequestRef, state.request]);

  useEffect(() => {
    if (presentation.navigateHome && state.request) router.dismissTo('/');
  }, [presentation.navigateHome, state.request]);
  const recovery = recoveryPresentation(
    state.request?.kind === 'Group' ? 'PostponeAll' : 'Postpone',
  );
  const resultFeedback = state.result
    ? commandFeedback(
        state.result,
        t('m_b47059d04e58') +
          (state.capture && state.targetMs != null
            ? formatTime(state.targetMs, state.capture.zoneId)
            : ''),
      )
    : null;
  useEffect(() => {
    if (
      !visible ||
      !state.acknowledged ||
      !state.result ||
      !['Scheduled', 'Applied'].includes(state.result.status) ||
      !resultFeedback
    )
      return;
    notify({
      message: resultFeedback.message,
      tone: resultFeedback.tone,
      scheduledOccurrenceId:
        state.request?.kind === 'Single' ? state.request.occurrenceId : undefined,
    });
    controller.close();
  }, [visible, state.acknowledged, state.request, state.result, resultFeedback, controller]);
  // The exact chosen target is already visible in the persistent chooser preview.
  const feedback = (
    <>
      {state.uncertain ? (
        <ActionFeedback message={recovery.message} tone="warning" />
      ) : resultFeedback ? (
        <ActionFeedback message={resultFeedback.message} tone={resultFeedback.tone} />
      ) : state.failure === 'stale' ? (
        <ActionFeedback message={t('postpone_stale')} tone="warning" />
      ) : state.failure === 'submit' ? (
        <ActionFeedback message={errorText(state.error, t('m_e47c7ded09d7'))} tone="danger" />
      ) : null}
      {state.queued && <Copy muted>{t('postpone_request_waiting')}</Copy>}
      {state.invalidRequest && (
        <ActionFeedback message={t('postpone_invalid_request')} tone="warning" />
      )}
    </>
  );
  const close = () => {
    controller.close();
  };
  const settings = () => {
    if (controller.close()) {
      localRequestRef.current = null;
      if (onAlarmSettings) onAlarmSettings();
      else router.push('/alarm-check');
    }
  };
  return (
    <>
      <Sheet
        purpose="form"
        visible={visible && !!state.request && !state.capture}
        title={t('postpone_action')}
        onClose={close}
        footer={
          <BottomActionBar>
            {!state.loading && (
              <Button
                label={t('m_942087cc2d41')}
                onPress={() => {
                  void controller.load();
                }}
              />
            )}
            <Button label={t('m_19766ed6ccb2')} variant="outlined" onPress={close} />
          </BottomActionBar>
        }
      >
        <ActionFeedback
          loading={state.loading}
          message={state.failure === 'load' ? t('postpone_load_failed') : undefined}
          tone="danger"
        />
        {state.queued && <Copy muted>{t('postpone_request_waiting')}</Copy>}
      </Sheet>
      <SheetPresence>
        {visible && !!state.capture && (
          <PostponeChooser
            key={JSON.stringify([state.request, state.capture.referenceAtMs])}
            draftOwner={draft}
            visible
            capture={state.capture}
            busy={state.submitting}
            uncertain={state.uncertain}
            acknowledged={state.acknowledged}
            eligible={state.eligible}
            feedback={feedback}
            retryLabel={recovery.retry}
            progressLabel={recovery.progress}
            acknowledgedLabel={
              destination === 'home' ? t('postpone_return_home') : t('m_59f6ec7bb281')
            }
            onClose={close}
            onSubmit={(target) => {
              // Custom validation may return after Close has promoted another request.
              if (controller.snapshot().capture !== state.capture) return;
              controller.submit(target);
              draft?.setFrozen(controller.isGuarded());
            }}
            onRetry={() => controller.retry()}
            onSelectionChange={() => controller.select()}
            onAlarmSettings={settings}
          />
        )}
      </SheetPresence>
    </>
  );
}
