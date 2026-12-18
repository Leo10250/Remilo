import { NavigationContext } from 'expo-router/react-navigation';
import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { requireOptionalNativeModule } from 'expo';
import { AccessibilityInfo, findNodeHandle, Platform, type View } from 'react-native';
import { presentation } from './atmosphere.generated';

const alwaysFocused = () => true;
const nativeFocus =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<{ focusControl(tag: number): Promise<boolean> }>(
        'RemiloFormGeometry',
      )
    : null;

export function restoreControlFocus(target: View) {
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

/** Arm only when opening a child route and restore the current instance of its trigger. */
export function useChildRouteReturnFocus(trigger: RefObject<View | null>) {
  const { focused, isFocused } = useRouteFocus();
  const returning = useRef(false);
  useEffect(() => {
    if (!focused || !returning.current) return;
    // Wait for the native stack to expose the returning screen to accessibility.
    const timer = setTimeout(() => {
      if (!isFocused()) return;
      returning.current = false;
      const target = trigger.current;
      if (!target || (target as View & { isConnected?: boolean }).isConnected === false) return;
      restoreControlFocus(target);
    }, presentation.contained.motion.focusReturnMs);
    return () => clearTimeout(timer);
  }, [focused, isFocused, trigger]);
  return () => {
    returning.current = true;
  };
}
