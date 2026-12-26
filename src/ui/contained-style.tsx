import type { AndroidSymbol } from 'expo-symbols';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
} from 'react';
import { Pressable, Text, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import { useLocale } from '../localization/react';
import type { AgendaClock } from '../domain/time-display';
import { presentation } from './atmosphere.generated';
import { containedTextStyle, type ContainedType } from './text-style';
import { useFontScaleOverride, useTheme } from './theme';
export { containedTextStyle, type ContainedType } from './text-style';

export const contained = presentation.contained;
export const containedLayout = contained.layout;

/** Covered routes can briefly report a zero width. Keeping the last usable
 * measurement preserves the mounted controls and their pending focus returns. */
export function onVisibleWidth(report: (width: number) => void) {
  return ({ nativeEvent }: LayoutChangeEvent) => {
    if (nativeEvent.layout.width > 0) report(nativeEvent.layout.width);
  };
}

export function ReminderSeparator() {
  return <View style={{ height: containedLayout.cardGap }} />;
}

export function useContainedColors(surface?: ReturnType<typeof useTheme>) {
  const inherited = useTheme();
  const base = surface ?? inherited;
  return useMemo(
    () => ({
      ...base,
      selectedInk: base.accent,
      segment: base.accent,
      segmentInk: base.accentInk,
      focus: base.accent,
      dot: base.border,
      checkOutline: base.border,
      next: base.accent,
      disabledInk: presentation.semantic[base.dark ? 'dark' : 'light'].disabledInk,
      disabledSurface: presentation.semantic[base.dark ? 'dark' : 'light'].disabledSurface,
    }),
    [base],
  );
}

export function segmentColors(
  colors: ReturnType<typeof useContainedColors>,
  selected: boolean,
  pressed: boolean,
  disabled: boolean,
) {
  if (disabled)
    return selected
      ? { backgroundColor: colors.muted, color: colors.surface }
      : { backgroundColor: colors.track, color: colors.disabledInk };
  if (pressed && !selected) return { backgroundColor: colors.trackPressed, color: colors.ink };
  return selected
    ? {
        backgroundColor: pressed ? colors.primaryPressed : colors.segment,
        color: colors.segmentInk,
      }
    : { backgroundColor: colors.track, color: colors.muted };
}

export function ContainedText({
  role,
  style,
  ...props
}: Omit<ComponentProps<typeof Text>, 'role'> & { role: ContainedType; ref?: Ref<Text> }) {
  const scale = useFontScaleOverride();
  const han = useLocale() === 'zh-Hans';
  return <Text {...props} style={[containedTextStyle(role, scale, han), style]} />;
}

export function ContainedClock({
  clock,
  ...props
}: Omit<ComponentProps<typeof ContainedText>, 'role' | 'children'> & { clock: AgendaClock }) {
  return (
    <ContainedText role="clock" {...props}>
      {typeof clock === 'string'
        ? clock
        : clock.map(({ kind, text }, index) =>
            kind === 'clock' ? (
              text
            ) : (
              <ContainedText
                key={index}
                role={kind === 'periodGap' ? 'clockPeriodGap' : 'clockPeriod'}
              >
                {text}
              </ContainedText>
            ),
          )}
    </ContainedText>
  );
}

// The packaged font keeps icons visible from the first frame, including at 200% text.
const materialSymbols = {
  add: 57669,
  alarm: 59477,
  alarm_off: 59479,
  arrow_back: 58820,
  bedtime: 61252,
  block: 57675,
  book: 59493,
  cancel: 58825,
  celebration: 60005,
  check: 58826,
  check_circle: 59500,
  checklist: 59057,
  chevron_right: 58828,
  close: 58829,
  content_copy: 57677,
  delete: 59506,
  delete_forever: 59691,
  download: 61584,
  eco: 59957,
  edit: 58313,
  error: 57344,
  event: 59512,
  expand_less: 58830,
  expand_more: 58831,
  filter_list: 57682,
  fitness_center: 60227,
  folder: 58055,
  format_list_numbered: 57922,
  history: 59529,
  home: 59530,
  hourglass_empty: 59531,
  image: 58356,
  info: 59534,
  language: 59540,
  link_off: 57711,
  lock: 59543,
  medication: 61491,
  menu: 58834,
  more_vert: 58836,
  notes: 57964,
  notification_important: 57348,
  notifications: 59380,
  open_in_new: 59550,
  palette: 58378,
  pause: 57396,
  play_arrow: 57399,
  radio_button_unchecked: 59446,
  refresh: 58837,
  remove_circle_outline: 57693,
  repeat: 57408,
  restart_alt: 61523,
  restaurant: 58732,
  restore: 59571,
  schedule: 59573,
  search: 59574,
  settings: 59576,
  snooze: 57414,
  stop: 57415,
  task_alt: 58086,
  tune: 58409,
  undo: 57702,
  upload: 61595,
  vibration: 58925,
  volume_up: 57424,
  warning: 57346,
} as const satisfies Partial<Record<AndroidSymbol, number>>;
export type IconName = keyof typeof materialSymbols;
const symbols = { ...materialSymbols, ...contained.agendaGlyphs };
export type ContainedIconName = keyof typeof symbols;

export function ContainedIcon({
  name,
  color,
  size,
}: {
  name: ContainedIconName;
  color: string;
  size: number;
}) {
  return (
    <Text
      aria-hidden
      importantForAccessibility="no"
      allowFontScaling={false}
      style={{
        fontFamily: 'RemiloSymbols',
        fontSize: size,
        lineHeight: size,
        includeFontPadding: false,
        color,
        textAlign: 'center',
      }}
    >
      {String.fromCharCode(symbols[name])}
    </Text>
  );
}

export function ContainedButton({
  children,
  style,
  primary,
  tonal,
  ...props
}: Omit<ComponentProps<typeof Pressable>, 'style'> & {
  style?: ViewStyle;
  primary?: boolean;
  tonal?: boolean;
}) {
  const colors = useContainedColors();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      onFocus={(event) => {
        setFocused(true);
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        props.onBlur?.(event);
      }}
      style={({ pressed }) => [
        {
          minWidth: containedLayout.control,
          minHeight: containedLayout.control,
          justifyContent: 'center',
          alignItems: 'center',
          borderRadius: 999,
          borderWidth: 2,
          borderColor:
            primary && (pressed || focused) && !props.disabled
              ? colors.accentInk
              : focused
                ? colors.focus
                : 'transparent',
          backgroundColor: primary
            ? props.disabled
              ? colors.disabledSurface
              : pressed
                ? colors.primaryPressed
                : colors.accent
            : pressed && !props.disabled
              ? tonal
                ? colors.tonalPressed
                : colors.canvasPressed
              : 'transparent',
        },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

export type TextWidthSample =
  | { role: ContainedType; text: string; clock?: never }
  | { role: 'clock'; text: string; clock: AgendaClock };

export function TextWidthProbe({
  samples,
  onMeasure,
}: {
  samples: readonly TextWidthSample[];
  onMeasure: (index: number, width: number) => void;
}) {
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', width: 1024, height: 0, overflow: 'hidden', opacity: 0 }}
    >
      {samples.map(({ role, text, clock }, index) => {
        const measure = {
          style: { alignSelf: 'flex-start' } as const,
          onLayout: (event: LayoutChangeEvent) =>
            onMeasure(index, Math.ceil(event.nativeEvent.layout.width)),
        };
        return clock !== undefined ? (
          <ContainedClock key={'refined|' + text} clock={clock} {...measure} />
        ) : (
          <ContainedText key={role + '|' + text} role={role} {...measure}>
            {text}
          </ContainedText>
        );
      })}
    </View>
  );
}

/** Publish the measurement together so layout events do not reflow the list one label at a time. */
export function useTextWidths(key: string, count: number) {
  const pending = useRef<{ key: string; values: number[] } | null>(null);
  const [measured, setMeasured] = useState<{ key: string; values: number[] }>();
  useLayoutEffect(() => {
    pending.current = { key, values: Array(count).fill(0) };
  }, [key, count]);
  const report = useCallback(
    (index: number, value: number) => {
      const request = pending.current;
      if (request?.key !== key || request.values[index] === value) return;
      request.values[index] = value;
      if (request.values.every((width) => width > 0))
        setMeasured({ key, values: [...request.values] });
    },
    [key],
  );
  return { widths: measured?.key === key ? measured.values : undefined, report };
}
