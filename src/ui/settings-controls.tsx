import { useLocalizedState, useLocale, useTranslation } from '../localization/react';

import { useTimeDisplay, useTimeFormatting } from './time-display';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Platform, View } from 'react-native';
import type { Atmosphere, AtmosphereSelection, Brightness } from '../domain/appearance';
import { clockPreferenceDate, clockPreferenceFromPicker } from '../domain/clock-preferences';
import { atmosphereNames } from '../domain/settings-presentation';
import {
  ActionFeedback,
  Choice,
  ConnectedGroup,
  Icon,
  RowSupport,
  SettingRow,
  Sheet,
} from './components';
import { atmosphereColors } from './colors';
import { contained } from './contained-style';
import { useReducedMotion } from './motion';
import { nativeAvailable } from './native';
import { restoreControlFocus, useRouteFocus } from './route-focus';
import { useAppearanceHold, useAtmosphere } from './theme';

export function ClockPreferenceRow({
  label,
  minutes,
  onChange,
  pickerOwnerRef,
}: {
  label: string;
  minutes: number;
  onChange: (minutes: number) => void;
  pickerOwnerRef: RefObject<symbol | null>;
}) {
  'use no memo';
  const t = useTranslation();
  const { clockPreferenceLabel } = useTimeFormatting();
  const timeDisplay = useTimeDisplay();
  const [picking, setPicking] = useState(false),
    [error, setError] = useLocalizedState('');
  const trigger = useRef<View>(null);
  const request = useRef<symbol | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { isFocused } = useRouteFocus();
  const reduced = useReducedMotion();
  // The native module is only available on web through the opt-in fixture resolver.
  const preview = Platform.OS === 'web' && nativeAvailable;
  useEffect(
    () => () => {
      clearTimeout(focusTimer.current);
      if (request.current && pickerOwnerRef.current === request.current) {
        pickerOwnerRef.current = null;
        if (Platform.OS === 'android') void DateTimePickerAndroid.dismiss('time').catch(() => {});
      }
    },
    [pickerOwnerRef],
  );
  useAppearanceHold(picking);
  const release = () => {
    pickerOwnerRef.current = null;
    setPicking(false);
  };
  const pick = () => {
    if (pickerOwnerRef.current || !isFocused() || (!preview && Platform.OS !== 'android')) return;
    const current = Symbol();
    request.current = current;
    pickerOwnerRef.current = current;
    setError('');
    setPicking(true);
    if (preview) {
      return;
    }
    const active = () => pickerOwnerRef.current === current;
    const finish = () => {
      release();
      clearTimeout(focusTimer.current);
      focusTimer.current = setTimeout(
        () => {
          const target = trigger.current;
          if (target && !pickerOwnerRef.current && isFocused()) restoreControlFocus(target);
        },
        reduced ? 0 : contained.motion.focusReturnMs,
      );
    };
    const fail = () => {
      if (active()) {
        finish();
        setError(t('m_67a437769493'));
      }
    };
    try {
      DateTimePickerAndroid.open({
        value: clockPreferenceDate(minutes),
        timeZoneName: 'UTC',
        mode: 'time',
        ...(timeDisplay.uses24HourClock == null ? {} : { is24Hour: timeDisplay.uses24HourClock }),
        onDismiss: () => {
          if (active()) finish();
        },
        onError: fail,
        onValueChange: (event) => {
          if (!active()) return;
          try {
            const next = clockPreferenceFromPicker(
              event.nativeEvent.timestamp,
              event.nativeEvent.utcOffset,
            );
            finish();
            if (isFocused()) onChange(next);
          } catch {
            fail();
          }
        },
      });
    } catch {
      fail();
    }
  };
  return (
    <View>
      <SettingRow
        intent="picker"
        icon="schedule"
        label={label}
        value={clockPreferenceLabel(minutes)}
        buttonRef={trigger}
        disabled={picking || (!preview && Platform.OS !== 'android')}
        onPress={pick}
      />
      {!!error && (
        <RowSupport>
          <ActionFeedback message={error} tone="danger" />
        </RowSupport>
      )}
      {preview && (
        <Sheet
          purpose="picker"
          title={label}
          visible={picking}
          returnFocusRef={trigger}
          onClose={release}
        >
          <ConnectedGroup radioGroup>
            {[...new Set([minutes, 480, 600, 840, 1020])].map((value) => (
              <Choice
                key={value}
                label={clockPreferenceLabel(value)}
                selected={value === minutes}
                onPress={() => {
                  release();
                  onChange(value);
                }}
              />
            ))}
          </ConnectedGroup>
        </Sheet>
      )}
    </View>
  );
}

function AtmosphereSwatch({ scene, brightness }: { scene: Atmosphere; brightness: Brightness }) {
  'use no memo';
  useLocale();
  const colors = atmosphereColors(scene, brightness);
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 32,
        height: 24,
        flexShrink: 0,
        borderRadius: 8,
        overflow: 'hidden',
        flexDirection: 'row',
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ flex: 1, backgroundColor: colors.surface }} />
      <View style={{ flex: 1, backgroundColor: colors.accent }} />
    </View>
  );
}
function AtmosphereChoice({
  value,
  selected,
  onPress,
}: {
  value: AtmosphereSelection;
  selected: boolean;
  onPress: () => void;
}) {
  'use no memo';
  const t = useTranslation();
  const { scene, brightness } = useAtmosphere();
  return (
    <Choice
      label={atmosphereNames[value]}
      selected={selected}
      onPress={onPress}
      accessibilityLabel={
        value === 'automatic' && selected
          ? t('m_11b1199e1cb3', { arg0: String(atmosphereNames[scene]) })
          : value === 'plain'
            ? t('appearance_plain_label')
            : atmosphereNames[value]
      }
      description={
        value === 'plain'
          ? t('appearance_plain_detail')
          : value === 'automatic' && selected
            ? t('m_6819898282aa', { arg0: String(atmosphereNames[scene]) })
            : undefined
      }
      thumbnail={
        value === 'automatic' ? (
          <View style={{ width: 32, alignItems: 'center' }}>
            <Icon name="schedule" />
          </View>
        ) : (
          <AtmosphereSwatch scene={value} brightness={brightness} />
        )
      }
    />
  );
}
export function AtmospherePicker({
  value,
  onChange,
}: {
  value: AtmosphereSelection;
  onChange: (value: AtmosphereSelection) => void;
}) {
  'use no memo';
  const t = useTranslation();
  const [open, setOpen] = useState(false),
    { scene, brightness } = useAtmosphere();
  const trigger = useRef<View>(null);
  return (
    <>
      <SettingRow
        intent="picker"
        icon="palette"
        label={t('m_402b3d52f2b5')}
        value={atmosphereNames[value]}
        description={
          value === 'automatic'
            ? t('m_6819898282aa', { arg0: String(atmosphereNames[scene]) })
            : undefined
        }
        onPress={() => setOpen(true)}
        buttonRef={trigger}
      >
        {value !== 'automatic' && <AtmosphereSwatch scene={value} brightness={brightness} />}
      </SettingRow>
      <Sheet
        purpose="picker"
        title={t('m_402b3d52f2b5')}
        visible={open}
        returnFocusRef={trigger}
        onClose={() => setOpen(false)}
      >
        <ConnectedGroup radioGroup>
          {(['automatic', 'sunrise', 'sky', 'evening', 'night', 'plain'] as const).map((choice) => (
            <AtmosphereChoice
              key={choice}
              value={choice}
              selected={value === choice}
              onPress={() => {
                onChange(choice);
                setOpen(false);
              }}
            />
          ))}
        </ConnectedGroup>
      </Sheet>
    </>
  );
}
