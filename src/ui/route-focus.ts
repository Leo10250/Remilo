import { NavigationContext } from 'expo-router/react-navigation';
import { useCallback, useContext, useSyncExternalStore } from 'react';

const alwaysFocused = () => true;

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
