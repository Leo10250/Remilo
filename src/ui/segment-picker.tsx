import { useState, type Ref } from 'react';
import { Keyboard, Pressable, View, useWindowDimensions } from 'react-native';
import {
  containedLayout as layout,
  ContainedText,
  onVisibleWidth,
  segmentColors,
  TextWidthProbe,
  useContainedColors,
  useTextWidths,
} from './contained-style';
import { FloatingSurface } from './floating-surface';
import { useFontScaleOverride } from './theme';
import { shape, space } from './tokens';

export type SegmentChoices<T extends string> = {
  entries: readonly { value: T; label: string; description?: string }[];
  value: T;
  disabled: boolean;
  onPrepare?: (choice: T) => void;
  onChange: (choice: T) => void;
};

type PickerProps<T extends string> = SegmentChoices<T> &
  (
    | { tabs: true; label?: never; selectedRef?: never }
    | { tabs?: false; label: string; selectedRef?: Ref<View> }
  );

/** Each option owns its fill and its one visible label. Native font metrics and
 * pixel rounding can never put a second copy outside the selected surface. */
export function SegmentPicker<T extends string>({
  tabs = false,
  label,
  entries,
  value,
  disabled,
  onPrepare,
  onChange,
  selectedRef,
}: PickerProps<T>) {
  const colors = useContainedColors();
  const { fontScale } = useWindowDimensions();
  const scale = useFontScaleOverride();
  const [available, setAvailable] = useState(0);
  const [focused, setFocused] = useState<T | null>(null);
  const samples = entries.map((entry) => ({ role: 'segment' as const, text: entry.label }));
  const key = JSON.stringify([fontScale, scale, samples]);
  const { widths, report } = useTextWidths(key, samples.length);
  const minimum = widths?.map((width) =>
    Math.max(layout.control, width + 2 * (layout.tabInset + space.sm)),
  );
  // Keep the same intrinsic widths through mount and selection. Measuring can
  // change the corner radius or stack a form, never reposition a row of tabs.
  const wrapped = !!minimum && available > 0 && minimum.reduce((a, b) => a + b, 0) > available;
  const stacked = !tabs && wrapped;

  const options = (
    <View
      accessibilityRole={tabs ? 'tablist' : 'radiogroup'}
      accessibilityLabel={label}
      onLayout={onVisibleWidth(setAvailable)}
      style={{ flexDirection: stacked ? 'column' : 'row', flexWrap: stacked ? 'nowrap' : 'wrap' }}
    >
      <TextWidthProbe key={key} samples={samples} onMeasure={report} />
      {entries.map((entry) => {
        const selected = entry.value === value;
        return (
          <Pressable
            key={entry.value}
            ref={selected ? selectedRef : undefined}
            accessibilityRole={tabs ? 'tab' : 'radio'}
            accessibilityLabel={entry.label}
            accessibilityHint={entry.description}
            accessibilityState={tabs ? { selected, disabled } : { checked: selected, disabled }}
            aria-selected={tabs ? selected : undefined}
            aria-checked={tabs ? undefined : selected}
            disabled={disabled}
            onPressIn={
              !disabled && !selected && onPrepare ? () => onPrepare(entry.value) : undefined
            }
            onPress={() => {
              if (!tabs) Keyboard.dismiss();
              onChange(entry.value);
            }}
            onFocus={() => setFocused(entry.value)}
            onBlur={() => setFocused(null)}
            style={() => ({
              minHeight: layout.control,
              minWidth: layout.control,
              maxWidth: '100%',
              flexGrow: stacked ? 0 : 1,
              padding: layout.tabInset - 2,
              borderWidth: 2,
              borderRadius: shape.roundAction,
              borderColor: focused === entry.value ? colors.focus : 'transparent',
            })}
          >
            {({ pressed }) => {
              const { color, backgroundColor } = segmentColors(colors, selected, pressed, disabled);
              // Android can flatten the transparent fill and lose its radius when
              // the next press changes only its color. Keep the native view alive.
              return (
                <View
                  collapsable={false}
                  style={{
                    flexGrow: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: shape.roundAction,
                    paddingVertical: space.xs,
                    paddingHorizontal: space.sm,
                    backgroundColor:
                      selected || (pressed && !disabled) ? backgroundColor : 'transparent',
                  }}
                >
                  <ContainedText role="segment" style={{ color, textAlign: 'center' }}>
                    {entry.label}
                  </ContainedText>
                </View>
              );
            }}
          </Pressable>
        );
      })}
    </View>
  );
  return tabs ? (
    <FloatingSurface overContent wrapped={wrapped} style={{ flex: 1 }}>
      {options}
    </FloatingSurface>
  ) : (
    <View
      style={{
        backgroundColor: colors.track,
        borderRadius: stacked ? shape.sheet : shape.roundAction,
      }}
    >
      {options}
    </View>
  );
}
