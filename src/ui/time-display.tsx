import { presentation as design } from './atmosphere.generated';
import { useLocale, useTranslation } from '../localization/react';
import { t, confirmLanguage } from '../localization';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type PropsWithChildren,
} from 'react';
import {
  AppState,
  ScrollView,
  Text,
  Pressable,
  ActivityIndicator,
  useColorScheme,
} from 'react-native';
import { palettes } from './colors';
import Alarm from '../../modules/remilo-alarm/src/RemiloAlarmModule';
import {
  displayClock,
  displayDateTime,
  TimeDisplayObservation,
  type TimeDisplayOptions,
} from '../domain/time-display';
import * as presentation from '../domain/presentation';
import { clockPreferenceLabel } from '../domain/clock-preferences';

const TimeDisplay = createContext<TimeDisplayOptions>({});
export function TimeDisplayProvider({ children }: PropsWithChildren) {
  'use no memo';
  useTranslation();
  const boot = useColorScheme() === 'dark' ? palettes.dark : palettes.light;
  const [options, setOptions] = useState<TimeDisplayOptions>({});
  const [ready, setReady] = useState(!Alarm);
  const [failed, setFailed] = useState(false);
  const retry = useRef<() => void>(() => {});
  useEffect(() => {
    const observation = new TimeDisplayObservation((next) => {
      confirmLanguage(next.resolvedLanguage ?? 'en');
      setOptions(next);
      setReady(true);
      setFailed(false);
    });
    const refresh = () => {
      const module = Alarm;
      if (module)
        void observation.refresh(async () => {
          try {
            return await module.getTimeDisplayPreferences();
          } catch (error) {
            setFailed(true);
            throw error;
          }
        });
    };
    retry.current = refresh;
    refresh();
    const native = Alarm?.addListener('onTimeDisplayPreferencesChanged', (next) =>
      observation.update(next),
    );
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      observation.close();
      native?.remove();
      app.remove();
    };
  }, []);
  if (!ready)
    return (
      <ScrollView
        style={{ backgroundColor: boot.background }}
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          gap: 16,
        }}
      >
        {failed ? (
          <>
            <Text
              style={{
                color: boot.ink,
                fontFamily: design.contained.type.body.family,
                fontSize: design.contained.type.body.size,
              }}
              accessibilityRole="alert"
            >
              {t('m_a74a73feb889', undefined, 'en')}
              {'\n'}
              {t('m_a74a73feb889', undefined, 'zh-Hans')}
            </Text>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => ({
                minHeight: 48,
                minWidth: 48,
                padding: 12,
                backgroundColor: pressed ? boot.primaryPressed : boot.accent,
                borderRadius: design.shape.roundAction,
                justifyContent: 'center',
              })}
              onPress={() => {
                setFailed(false);
                retry.current();
              }}
            >
              <Text
                style={{
                  color: boot.accentInk,
                  fontFamily: design.contained.type.action.family,
                  fontSize: design.contained.type.action.size,
                }}
              >
                {t('startup_retry', undefined, 'en')} / {t('startup_retry', undefined, 'zh-Hans')}
              </Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color={boot.accent} />
        )}
      </ScrollView>
    );
  return <TimeDisplay.Provider value={options}>{children}</TimeDisplay.Provider>;
}
export function TimeDisplayOverride({
  options,
  children,
}: PropsWithChildren<{ options: TimeDisplayOptions }>) {
  'use no memo';
  useLocale();
  return <TimeDisplay.Provider value={options}>{children}</TimeDisplay.Provider>;
}
export function useTimeDisplay() {
  return useContext(TimeDisplay);
}
export function useTimeFormatting() {
  const options = useTimeDisplay();
  return useMemo(
    () => ({
      shortTime: (value: number, zone?: string) => displayClock(value, zone, options),
      formatDate: (value: number, zone?: string) => presentation.fullDate(value, zone, options),
      repeatTiming: (
        slot: Parameters<typeof presentation.repeatTiming>[0],
        template: Parameters<typeof presentation.repeatTiming>[1],
        full = false,
      ) => presentation.repeatTiming(slot, template, options, full),
      formatTime: (value: number | null | undefined, zone?: string) =>
        value == null ? t('m_29605b40c59d') : displayDateTime(value, zone, options, true),
      shortDateTime: (value: number, zone?: string) => displayDateTime(value, zone, options),
      clockPreferenceLabel: (minutes: number) =>
        clockPreferenceLabel(minutes, options.localeTag, options),
      pinnedDateTime: (value: number, zone: string) =>
        presentation.pinnedDateTime(value, zone, undefined, options),
      scheduleDateTime: (value: number, zone?: string, now?: number) =>
        presentation.scheduleDateTime(value, zone, now, options),
      eventRange: (item: presentation.ScheduleItem, now?: number, omitDate?: boolean) =>
        presentation.eventRange(item, now, omitDate, options),
      alertPresentation: (item: presentation.ScheduleItem, draft?: boolean, now?: number) =>
        presentation.alertPresentation(item, draft, now, options),
      detailSchedulePresentation: (item: presentation.ScheduleItem, now?: number) =>
        presentation.detailSchedulePresentation(item, now, options),
      reminderBrowsingPresentation: (
        item: presentation.ScheduleItem & { agendaAtMs?: number },
        now?: number,
        context?: presentation.CardContext,
      ) => presentation.reminderBrowsingPresentation(item, now, context, options),
    }),
    [options],
  );
}
