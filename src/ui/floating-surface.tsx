import { Platform, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import { floatingColors, withAlpha, type Colors } from './colors';
import { contained, useContainedColors } from './contained-style';
import { shape } from './tokens';

const { floating } = contained;

/** Use native elevation on devices that predate Android's outset shadow support. */
export function floatingShadow(colors: Colors, primary = false): ViewStyle {
  const tone = colors.dark ? floating.dark : floating.light;
  if (Platform.OS === 'android' && Number(Platform.Version) < 28) return { elevation: tone.lift };
  const shadow = colors.dark ? '#000000' : primary ? colors.accent : colors.ink;
  const opacity = primary && !colors.dark ? tone.shadowAlpha * 2 : tone.shadowAlpha;
  return {
    boxShadow: [
      {
        offsetX: 0,
        offsetY: floating.offset,
        blurRadius: floating.blur,
        color: withAlpha(shadow, opacity),
      },
      { offsetX: 0, offsetY: 1, blurRadius: 3, color: withAlpha(shadow, opacity / 2) },
    ],
  };
}

/**
 * Navigation sits above the reading surface. Draw the two edges separately so
 * the highlight neither changes the touch box nor consumes room inside a pill.
 */
export function FloatingSurface({
  style,
  children,
  wrapped = false,
  overContent = false,
  ...props
}: ViewProps & { wrapped?: boolean; overContent?: boolean }) {
  const colors = useContainedColors();
  const palette = floatingColors(colors);
  const radius = wrapped ? shape.sheet : shape.roundAction;
  return (
    <View
      {...props}
      style={[
        {
          backgroundColor: overContent ? palette.overContent : palette.surface,
          borderRadius: radius,
          ...floatingShadow(colors),
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        aria-hidden
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius,
            borderWidth: floating.edge,
            borderColor: palette.edge,
            borderTopColor: palette.highlight,
            borderBottomColor: palette.lowerEdge,
          },
        ]}
      />
      {children}
    </View>
  );
}
