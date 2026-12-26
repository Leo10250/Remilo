import { presentation } from './atmosphere.generated';
import type { Atmosphere, Brightness } from '../domain/appearance';

/** Blend two opaque theme roles without leaving a translucent reading surface. */
export function blendColors(surface: string, tint: string, fraction: number) {
  const surfaceRgb = Number.parseInt(surface.slice(1), 16);
  const tintRgb = Number.parseInt(tint.slice(1), 16);
  const channels = [16, 8, 0].map((shift) => {
    const base = (surfaceRgb >> shift) & 255;
    const overlay = (tintRgb >> shift) & 255;
    return Math.round(base + (overlay - base) * fraction)
      .toString(16)
      .padStart(2, '0');
  });
  return '#' + channels.join('');
}

export type Colors = {
  dark: boolean;
  background: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accentInk: string;
  track: string;
  trackPressed: string;
  canvasPressed: string;
  selectedSurface: string;
  selectedPressed: string;
  disabledInk: string;
  disabledSurface: string;
  primaryPressed: string;
  pressedOutline: string;
  rail: string;
  count: string;
  soft: string;
  sheetRow: string;
  tonalPressed: string;
  tonalPressedInk: Pick<Colors, 'ink' | 'muted' | 'accent' | 'danger' | 'warning' | 'success'>;
  border: string;
  danger: string;
  dangerInk: string;
  dangerPressed: string;
  warning: string;
  success: string;
};
export function floatingColors(colors: Colors) {
  const { floating } = presentation.contained;
  const tone = colors.dark ? floating.dark : floating.light;
  const surface = blendColors(colors.surface, '#ffffff', tone.surfaceLift);
  return {
    top: blendColors(colors.background, colors.track, tone.headerTint),
    surface: withAlpha(surface, tone.surfaceAlpha),
    overContent: withAlpha(surface, floating.overContentAlpha),
    edge: withAlpha('#ffffff', tone.rimAlpha / 2),
    highlight: withAlpha('#ffffff', tone.rimAlpha),
    lowerEdge: withAlpha(colors.ink, colors.dark ? 0.06 : 0.045),
  };
}

/** Keep selected text readable while the insertion point and handles stay opaque. */
export function textSelection(colors: Colors) {
  return {
    selectionColor: withAlpha(colors.accent, 0.24),
    selectionHandleColor: colors.accent,
    cursorColor: colors.accent,
  };
}

export function withAlpha(hex: string, value: number) {
  return (
    hex +
    Math.round(255 * value)
      .toString(16)
      .padStart(2, '0')
  );
}

export function atmosphereColors(scene: Atmosphere, brightness: Brightness) {
  const pair =
      scene === 'plain'
        ? presentation.plain[brightness]
        : presentation.pairs[`${scene}-${brightness}`],
    semantic = presentation.semantic[brightness];
  const roles = { ...pair, ...semantic };
  const alias = presentation.roleAliases;
  const { tonalPress } = presentation.contained;
  // Keep the row visible against its parent and preserve secondary text contrast.
  const pressedInk = (color: string) => blendColors(color, pair.onSurface, tonalPress.inkFraction);
  return {
    dark: brightness === 'dark',
    background: pair.canvas,
    surface: pair.surface,
    ink: pair.onSurface,
    muted: pair.onSurfaceVariant,
    accent: pair.primary,
    accentInk: pair.onPrimary,
    soft: pair.container,
    track: pair.container,
    trackPressed: pair.trackPressed,
    canvasPressed: pair.canvasPressed,
    selectedPressed: pair.selectedPressed,
    pressedOutline: pair.pressedOutline,
    rail: 'rail' in pair ? pair.rail : pair.container,
    count: 'count' in pair ? pair.count : pair.container,
    sheetRow: pair.surface,
    tonalPressed: pair.secondaryPressed,
    tonalPressedInk: {
      ink: pair.onSurface,
      muted: pressedInk(pair.onSurfaceVariant),
      accent: pressedInk(pair.primary),
      danger: pressedInk(semantic.error),
      warning: pressedInk(semantic.warning),
      success: pressedInk(semantic.success),
    },
    border: pair.outline,
    danger: semantic.error,
    warning: semantic.warning,
    success: semantic.success,
    outline: pair.outline,
    focus: roles[alias.focus],
    primaryPressed: pair.primaryPressed,
    onPrimaryPressed: roles[alias.onPrimaryPressed],
    secondaryPressed: pair.secondaryPressed,
    onSecondaryPressed: pair.onSecondaryPressed,
    disabledSurface: semantic.disabledSurface,
    disabledInk: semantic.disabledInk,
    selectedSurface: roles[alias.selectedSurface],
    selectedInk: roles[alias.selectedInk],
    inverseSurface: semantic.inverseSurface,
    inverseInk: semantic.inverseInk,
    inverseAction: pair.inverseAction,
    dangerSurface: roles[alias.dangerSurface],
    dangerInk: roles[alias.dangerInk],
    dangerPressed: roles[alias.dangerPressed],
  };
}
export const palettes = {
  light: atmosphereColors('sky', 'light'),
  dark: atmosphereColors('sky', 'dark'),
};
