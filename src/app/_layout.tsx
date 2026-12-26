import { useLocale } from '../localization/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, type PropsWithChildren } from 'react';
import { AppState, Platform, View } from 'react-native';
import { useRouteFocus } from '../ui/route-focus';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import RemiloAlarm from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import type { Capabilities } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import { queryRefresh, timeDependentQuery } from '../domain/query-refresh';
import { ThemeProvider, useTheme } from '../ui/theme';
import PresentationPreview from '../ui/presentation-preview';
import { TimeDisplayProvider } from '../ui/time-display';
import { ConfirmationHost } from '../ui/confirmation-dialog';
import { SheetRoute } from '../ui/route-sheet';
import { PostponeLifecycle, refreshPostpone } from '../ui/postpone-host';
import { LauncherQuickAdd } from '../ui/launcher-quick-add';
import { creationOrigin, type OriginParams } from '../domain/navigation';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function RootLayout() {
  'use no memo';
  useLocale();
  useEffect(() => {
    const refreshes = queryRefresh(client);
    let active = AppState.currentState == null || AppState.currentState === 'active';
    let activation = 0;
    let permissions: (boolean | undefined)[] | undefined;
    let reconcile: Promise<void> | undefined;
    refreshes.setForeground(active);
    const refresh = () => {
      if (active) refreshPostpone();
      refreshes.request();
    };
    const recover = () => {
      reconcile ??= Promise.resolve(RemiloAlarm?.reconcile())
        .catch(() => undefined)
        .finally(() => {
          reconcile = undefined;
        });
      return reconcile;
    };
    const app = AppState.addEventListener('change', (state) => {
      const nextActive = state === 'active';
      if (nextActive === active) return;
      active = nextActive;
      const current = ++activation;
      refreshes.setForeground(false);
      if (active)
        void recover().then(() => {
          if (current !== activation) return;
          refresh();
          refreshes.setForeground(true);
        });
    });
    const native = RemiloAlarm?.addListener('onChange', refresh);
    const stopCapabilities = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      if (event.query.queryKey[0] !== 'capabilities') return;
      const caps = event.query.state.data as Capabilities;
      const next = [
        caps.unlocked,
        caps.exactAlarms,
        caps.notifications,
        caps.channelEnabled,
        caps.notificationChannelEnabled,
        caps.routineChannelEnabled,
        caps.fullScreen,
      ];
      const changed = permissions?.some((value, index) => value !== next[index]);
      permissions = next;
      if (active && changed) void recover().then(refresh);
    });
    let dateRefresh: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Date.now();
      if (active) refreshes.request(timeDependentQuery(now, client));
      dateRefresh = setTimeout(tick, 60_000 - (now % 60_000));
    };
    dateRefresh = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    return () => {
      active = false;
      activation++;
      refreshes.setForeground(false);
      app.remove();
      native?.remove();
      stopCapabilities();
      clearTimeout(dateRefresh);
    };
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={client}>
          <TimeDisplayProvider>
            <ThemeProvider>
              <PresentationPreview>
                <Navigation />
                <ConfirmationHost />
                <PostponeLifecycle />
                <LauncherQuickAdd />
              </PresentationPreview>
            </ThemeProvider>
          </TimeDisplayProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
// Native ScreenStack blocks focus in covered screens. On web, pointerEvents
// and aria-hidden alone leave descendants reachable by Tab.
function WebRouteBoundary({ children }: PropsWithChildren) {
  const { focused } = useRouteFocus();
  const root = useRef<View>(null);
  useLayoutEffect(() => {
    const node = root.current as (View & { inert: boolean }) | null;
    if (node) node.inert = !focused;
  }, [focused]);
  return (
    <View ref={root} style={{ flex: 1 }}>
      {children}
    </View>
  );
}

const sheetRoutes = ['edit', 'routine-edit', 'reminder/[id]'];
function Navigation() {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <Stack
        screenLayout={({ route, children }) => {
          const screen = sheetRoutes.includes(route.name) ? (
            <SheetRoute sheetRoutes={sheetRoutes}>{children}</SheetRoute>
          ) : (
            <>{children}</>
          );
          return Platform.OS === 'web' ? <WebRouteBoundary>{screen}</WebRouteBoundary> : screen;
        }}
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
      >
        {sheetRoutes.map((name) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              gestureEnabled: false,
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
        ))}
        <Stack.Screen
          name="records"
          options={({ route }) => ({
            animation:
              creationOrigin((route.params ?? {}) as OriginParams).kind === 'list'
                ? undefined
                : 'none',
          })}
        />
      </Stack>
    </>
  );
}
