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
export function atmosphereColors(scene: Atmosphere, brightness: Brightness) {
  const pair =
      scene === 'plain'
        ? presentation.plain[brightness]
        : presentation.pairs[`${scene}-${brightness}`],
    semantic = presentation.semantic[brightness];
  const roles = { ...pair, ...semantic };
  const alias = presentation.roleAliases;
  const { row, tonalPress } = presentation.contained;
  const sheetRow = blendColors(pair.surface, pair.container, row.sheetTintFraction);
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
    sheetRow,
    tonalPressed: blendColors(sheetRow, pair.primary, tonalPress.accentFraction),
    tonalPressedInk: {
      ink: pair.onSurface,
      muted: pressedInk(pair.onSurfaceVariant),
      accent: pressedInk(pair.primary),
      danger: pressedInk(semantic.error),
      warning: semantic.warning,
      success: pressedInk(semantic.success),
    },
    border: pair.outline,
    danger: semantic.error,
    warning: semantic.warning,
    success: semantic.success,
    outline: pair.outline,
    focus: roles[alias.focus],
    primaryPressed: roles[alias.primaryPressed],
    onPrimaryPressed: roles[alias.onPrimaryPressed],
    secondaryPressed: roles[alias.secondaryPressed],
    onSecondaryPressed: roles[alias.onSecondaryPressed],
    disabledSurface: semantic.disabledSurface,
    disabledInk: semantic.disabledInk,
    selectedSurface: roles[alias.selectedSurface],
    selectedInk: roles[alias.selectedInk],
    inverseSurface: semantic.inverseSurface,
    inverseInk: semantic.inverseInk,
    inverseAction: semantic.inverseAction,
    dangerSurface: roles[alias.dangerSurface],
    dangerInk: roles[alias.dangerInk],
    dangerPressed: roles[alias.dangerPressed],
  };
}
export const palettes = {
  light: atmosphereColors('sky', 'light'),
  dark: atmosphereColors('sky', 'dark'),
};
