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
import { useAtmosphere, useFontScaleOverride, useTheme } from './theme';
export { containedTextStyle, type ContainedType } from './text-style';

export const contained = presentation.contained;
export const containedLayout = contained.layout;

export function useContainedColors(surface?: ReturnType<typeof useTheme>) {
  const inherited = useTheme();
  const base = surface ?? inherited;
  const { scene, brightness } = useAtmosphere();
  return useMemo(() => {
    const selection = {
      selectedSurface: base.soft,
      selectedInk: base.accent,
      track: base.soft,
      segment: base.accent,
      segmentInk: base.accentInk,
      focus: base.accent,
      rail: base.soft,
      dot: base.border,
      checkOutline: base.border,
      next: base.accent,
      disabledInk: presentation.semantic[brightness].disabledInk,
      disabledSurface: presentation.semantic[brightness].disabledSurface,
    };
    return scene === 'sunrise'
      ? { ...base, ...contained.sunrise[brightness] }
      : { ...base, ...selection };
  }, [base, scene, brightness]);
}

export function segmentColors(
  colors: ReturnType<typeof useContainedColors>,
  selected: boolean,
  pressed: boolean,
  disabled: boolean,
) {
  if (disabled) return { backgroundColor: colors.disabledSurface, color: colors.disabledInk };
  if (pressed && !selected) return { backgroundColor: colors.tonalPressed, color: colors.ink };
  return selected
    ? { backgroundColor: colors.segment, color: colors.segmentInk }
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

// Embedded subset of the same Material Symbols family used by shared Icon.
// A fixed-size glyph stays independent of the accessibility text scale.
const symbols = {
  ...contained.agendaGlyphs,
  add: 57669,
  arrow_back: 58820,
  check: 58826,
  check_circle: 59500,
  chevron_right: 58828,
  close: 58829,
  delete: 59506,
  event: 59512,
  expand_more: 58831,
  expand_less: 58830,
  folder: 58055,
  more_vert: 58836,
  search: 59574,
  settings: 59576,
  tune: 58409,
} as const;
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
          backgroundColor: props.disabled
            ? colors.disabledSurface
            : primary
              ? colors.accent
              : tonal
                ? pressed
                  ? colors.tonalPressed
                  : colors.soft
                : pressed
                  ? colors.selectedSurface
                  : colors.surface,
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
