import { NavigationContext } from 'expo-router/react-navigation';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { requireOptionalNativeModule } from 'expo';
import { AccessibilityInfo, findNodeHandle, Platform, type View } from 'react-native';
import { confirmations } from './confirmation-state';
import { presentation } from './atmosphere.generated';

const alwaysFocused = () => true;

/** Pointer blocking and aria-hidden alone leave covered controls reachable by Tab. */
export function useWebInert(inactive: boolean) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as (View & { inert: boolean }) | null;
    if (node) node.inert = inactive;
  }, [inactive]);
  return ref;
}

const nativeFocus =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<{ focusControl(tag: number): Promise<boolean> }>(
        'RemiloFormGeometry',
      )
    : null;

function available(target: View | null): target is View {
  const node = target as
    | (View & {
        isConnected?: boolean;
        disabled?: boolean;
        getAttribute?(name: string): string | null;
      })
    | null;
  return (
    !!node &&
    node.isConnected !== false &&
    !node.disabled &&
    node.getAttribute?.('aria-disabled') !== 'true'
  );
}

export function restoreControlFocus(target: View) {
  if (!available(target)) return;
  if (Platform.OS === 'web') {
    (target as View & { focus(options: { preventScroll: boolean }): void }).focus({
      preventScroll: true,
    });
    return;
  }
  target.focus();
  if (Platform.OS !== 'android') return;
  const tag = findNodeHandle(target);
  if (tag != null && nativeFocus) {
    void nativeFocus.focusControl(tag).catch(() => {});
  } else {
    AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }
}

/** Shared UI also renders in the router-free presentation fixture. */
export function useRouteFocus() {
  const navigation = useContext(NavigationContext);
  const subscribe = useCallback(
    (update: () => void) => {
      const focus = navigation?.addListener('focus', update);
      const blur = navigation?.addListener('blur', update);
      return () => {
        focus?.();
        blur?.();
      };
    },
    [navigation],
  );
  const isFocused = navigation?.isFocused ?? alwaysFocused;
  return { focused: useSyncExternalStore(subscribe, isFocused, isFocused), isFocused };
}

// Opening a successor during the dismissal animation invalidates the pending return.
let opening = 0;
export function useModalReturnFocus(
  requested: boolean,
  trigger: RefObject<View | null> | undefined,
  when: (() => boolean) | undefined,
  reduced: boolean,
  pending = false,
) {
  const { focused, isFocused } = useRouteFocus();
  const visible = requested && focused;
  const wasVisible = useRef(false);
  const guard = useRef(when);
  useEffect(() => {
    guard.current = when;
  }, [when]);
  useEffect(() => {
    // A command can outlive its sheet. Wait for its result before resolving a
    // possibly removed row, without arming returns for unrelated commands.
    if (pending && focused && !visible) return;
    const closed = wasVisible.current && !visible;
    if (!wasVisible.current && visible) opening++;
    wasVisible.current = visible;
    // A centered confirmation owns cancellation focus, including when it
    // replaces the command menu in the same React commit.
    if (
      !closed ||
      !focused ||
      !trigger ||
      confirmations.getSnapshot() ||
      guard.current?.() === false
    )
      return;
    const owner = opening;
    const restore = () => {
      if (
        owner !== opening ||
        !isFocused() ||
        confirmations.getSnapshot() ||
        guard.current?.() === false
      )
        return;
      const target = trigger.current;
      if (target) restoreControlFocus(target);
    };
    // React Native Web removes its focus trap in a follow-up render, even
    // without animation. Let that commit before focusing the original row.
    let frame: number | undefined;
    const timer = setTimeout(
      () => {
        if (Platform.OS === 'web' && reduced) frame = requestAnimationFrame(restore);
        else restore();
      },
      reduced ? 0 : presentation.contained.motion.focusReturnMs,
    );
    return () => {
      clearTimeout(timer);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [visible, focused, trigger, reduced, isFocused, pending]);
  return { visible, isFocused };
}

/** Arm only when opening a child route and restore the current instance of its trigger. */
export function useChildRouteReturnFocus(
  trigger: RefObject<View | null>,
  fallback?: RefObject<View | null>,
) {
  const { focused, isFocused } = useRouteFocus();
  const returning = useRef(false);
  useEffect(() => {
    if (!focused || !returning.current) return;
    // Wait for the native stack to expose the returning screen to accessibility.
    const timer = setTimeout(() => {
      if (!isFocused()) return;
      returning.current = false;
      const target = trigger.current ?? fallback?.current;
      if (target) restoreControlFocus(target);
    }, presentation.contained.motion.focusReturnMs);
    return () => clearTimeout(timer);
  }, [focused, isFocused, trigger, fallback]);
  return () => {
    returning.current = true;
  };
}
