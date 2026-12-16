import { useLocale } from '../localization/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import RemiloAlarm from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import { ThemeProvider, useTheme } from '../ui/theme';
import PresentationPreview from '../ui/presentation-preview';
import { TimeDisplayProvider } from '../ui/time-display';
import { ConfirmationHost } from '../ui/confirmation-dialog';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // Native mutations and onChange invalidate affected keys explicitly;
      // keeping cached tab data warm lets revisited tabs render on frame 0.
      staleTime: 30_000,
    },
  },
});

const refreshScopes = [
  ['reminders'],
  ['lists'],
  ['no-list-overdue'],
  ['capabilities'],
  ['settings'],
  ['routines'],
  ['routine-session'],
  ['routine-history'],
  ['repeat-families'],
  ['series'],
  ['occurrence'],
  ['agenda-ringing-members'],
] as const;

export default function RootLayout() {
  'use no memo';
  useLocale();
  useEffect(() => {
    const refresh = () => {
      for (const queryKey of refreshScopes) void client.invalidateQueries({ queryKey });
    };
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void RemiloAlarm?.reconcile();
        refresh();
      }
    });
    const native = RemiloAlarm?.addListener('onChange', refresh);
    // Presentation refresh only: due status and date groups change while a screen stays open.
    const dateRefresh = setInterval(() => {
      if (AppState.currentState === 'active') {
        void client.invalidateQueries({ queryKey: ['reminders'] });
        void client.invalidateQueries({ queryKey: ['no-list-overdue'] });
        void client.invalidateQueries({ queryKey: ['capabilities'] });
        void client.invalidateQueries({ queryKey: ['routine-session'] });
      }
    }, 60_000);
    return () => {
      app.remove();
      native?.remove();
      clearInterval(dateRefresh);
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
              </PresentationPreview>
            </ThemeProvider>
          </TimeDisplayProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
function Navigation() {
  'use no memo';
  useLocale();
  const colors = useTheme();
  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
      />
    </>
  );
}
