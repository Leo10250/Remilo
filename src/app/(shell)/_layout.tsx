import { router, useIsFocused } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { TabActions, useNavigationState } from 'expo-router/react-navigation';
import { useRef, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WindowGeometryRegion } from '../../ui/form-viewport';
import { RootNavigation } from '../../ui/navigation';
import { useContainedColors } from '../../ui/contained-style';
import { TabChromeProvider, useTabChrome } from '../../ui/tab-chrome';
import { originParams } from '../../domain/navigation';
import { nativeAvailable } from '../../ui/native';
import { useChildRouteReturnFocus } from '../../ui/route-focus';

export const unstable_settings = { initialRouteName: 'index' };

const tabNames = {
  agenda: 'index',
  lists: 'lists',
  completed: 'completed',
  trash: 'trash',
} as const;

function Dock({ state, navigation }: BottomTabBarProps) {
  const focused = useIsFocused();
  const name = state.routes[state.index].name;
  const kind = name === 'trash' || name === 'completed' || name === 'lists' ? name : 'agenda';
  const chrome = useTabChrome(kind);
  const colors = useContainedColors();
  const creationTrigger = useRef<View>(null);
  const restoreCreationTrigger = useChildRouteReturnFocus(creationTrigger);
  return (
    <SafeAreaView
      edges={['left', 'right']}
      pointerEvents={focused ? 'auto' : 'none'}
      aria-hidden={!focused}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      style={{ backgroundColor: colors.background, display: chrome?.hidden ? 'none' : 'flex' }}
    >
      <WindowGeometryRegion fill={false}>
        <RootNavigation
          destination={kind}
          dockReady={!!chrome}
          disabled={chrome?.disabled}
          isGuarded={chrome?.isGuarded}
          creation={
            chrome?.creation ??
            (kind !== 'agenda' && nativeAvailable && chrome && !chrome.hidden
              ? {
                  bindTrigger: (node) => {
                    creationTrigger.current = node;
                  },
                  onPress: () => {
                    restoreCreationTrigger();
                    router.push({ pathname: '/edit', params: originParams({ kind }) });
                  },
                }
              : undefined)
          }
          onChoose={(next) => navigation.dispatch(TabActions.jumpTo(tabNames[next]))}
        />
      </WindowGeometryRegion>
    </SafeAreaView>
  );
}

function DestinationSurface({ children, routeKey }: { children: ReactNode; routeKey: string }) {
  // A transparent child route blurs its parent. Keep just the selected tab
  // visible behind the scrim while isolating input and accessibility.
  const selected = useNavigationState((state) => state.routes[state.index]?.key === routeKey);
  const focused = useIsFocused();
  return (
    <View
      style={{ flex: 1, display: !selected && Platform.OS === 'web' ? 'none' : 'flex' }}
      pointerEvents={focused ? 'auto' : 'none'}
      aria-hidden={!focused}
      accessibilityElementsHidden={!focused}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </View>
  );
}

export default function ShellLayout() {
  return (
    <TabChromeProvider>
      <Tabs
        backBehavior="none"
        detachInactiveScreens
        screenOptions={{ animation: 'none', freezeOnBlur: false, headerShown: false, lazy: true }}
        screenLayout={({ children, route }) => (
          <DestinationSurface routeKey={route.key}>{children}</DestinationSurface>
        )}
        tabBar={(props) => <Dock {...props} />}
      />
    </TabChromeProvider>
  );
}
