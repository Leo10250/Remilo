import { useState, type Ref } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import {
  containedLayout,
  ContainedIcon,
  ContainedText,
  onVisibleWidth,
  segmentColors,
  TextWidthProbe,
  useContainedColors,
  useTextWidths,
} from './contained-style';
import { useFontScaleOverride } from './theme';
import { shape, space } from './tokens';

/** Mutually exclusive form values, distinct from tabs that navigate between result sets. */
export function SegmentPicker<T extends string>({
  label,
  entries,
  value,
  disabled,
  onChange,
  selectedRef,
}: {
  label: string;
  entries: readonly { value: T; label: string; description?: string }[];
  value: T;
  disabled: boolean;
  onChange: (choice: T) => void;
  selectedRef?: Ref<View>;
}) {
  const colors = useContainedColors();
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const [available, setAvailable] = useState(0);
  const [focused, setFocused] = useState<T | null>(null);
  const samples = entries.map((entry) => ({ role: 'value' as const, text: entry.label }));
  const key = JSON.stringify([fontScale, scale, samples]);
  const { widths, report } = useTextWidths(key, samples.length);
  const minimum = widths?.map((width) =>
    Math.max(containedLayout.control, width + space.gutter + 4),
  );
  const remaining = minimum
    ? available - minimum.reduce((a, b) => a + b, 0) - space.xs * (entries.length + 1)
    : 0;
  const stacked = remaining < 0;
  const checkSize = 18;
  const checkFits = remaining >= (checkSize + space.xs) * entries.length;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      onLayout={onVisibleWidth(setAvailable)}
      style={{
        flexDirection: stacked ? 'column' : 'row',
        backgroundColor: colors.track,
        borderRadius: stacked ? shape.group : shape.roundAction,
        padding: space.xs,
        gap: space.xs,
      }}
    >
      <TextWidthProbe key={key} samples={samples} onMeasure={report} />
      {entries.map((entry, index) => {
        const checked = value === entry.value;
        return (
          <Pressable
            key={entry.value}
            ref={checked ? selectedRef : undefined}
            accessibilityRole="radio"
            accessibilityLabel={entry.label}
            accessibilityHint={entry.description}
            accessibilityState={{ checked, disabled }}
            aria-checked={checked}
            disabled={disabled}
            onPress={() => onChange(entry.value)}
            onFocus={() => setFocused(entry.value)}
            onBlur={() => setFocused(null)}
            style={({ pressed }) => ({
              flexGrow: stacked ? 0 : 1,
              flexBasis: stacked ? undefined : (minimum?.[index] ?? 0),
              minHeight: containedLayout.control,
              flexDirection: 'row',
              gap: stacked ? space.sm : space.xs,
              justifyContent: stacked ? 'flex-start' : 'center',
              alignItems: 'center',
              paddingHorizontal: space.sm,
              paddingVertical: space.xs,
              borderWidth: 2,
              borderRadius: stacked ? shape.group - space.xs : shape.roundAction,
              borderColor:
                focused === entry.value
                  ? checked
                    ? colors.accentInk
                    : colors.focus
                  : 'transparent',
              backgroundColor: segmentColors(colors, checked, pressed, disabled).backgroundColor,
            })}
          >
            {({ pressed }) => {
              const { color } = segmentColors(colors, checked, pressed, disabled);
              return (
                <>
                  {checked && checkFits && (
                    <ContainedIcon name="check" color={color} size={checkSize} />
                  )}
                  {stacked && (
                    <View style={{ width: 20 }}>
                      {checked && <ContainedIcon name="check" color={color} size={20} />}
                    </View>
                  )}
                  <ContainedText
                    role="value"
                    style={{
                      color,
                      flexShrink: 1,
                      textAlign: stacked ? 'left' : 'center',
                      textDecorationLine:
                        checked && disabled && !checkFits && !stacked ? 'underline' : 'none',
                    }}
                  >
                    {entry.label}
                  </ContainedText>
                </>
              );
            }}
          </Pressable>
        );
      })}
    </View>
  );
}
