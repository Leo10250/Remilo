import { currentLanguage } from '../localization';
import { presentation } from './atmosphere.generated';
export const typography = presentation.typography;
export const space = presentation.spacing;
export const shape = presentation.shape;

/** Keep the row background and every press target on the same group outline. */
export function connectedCorners(index: number, count: number) {
  const top = index === 0 ? shape.group : shape.connectedInner;
  const bottom = index === count - 1 ? shape.group : shape.connectedInner;
  return {
    borderTopLeftRadius: top,
    borderTopRightRadius: top,
    borderBottomLeftRadius: bottom,
    borderBottomRightRadius: bottom,
  };
}

export function lineHeightFor(size: number, englishMultiplier = 1.4): number {
  if (currentLanguage() !== 'zh-Hans') return size * englishMultiplier;
  const roles = presentation.localeTypography['zh-Hans'];
  return (
    Object.values(roles).find((role) => role.size === size)?.lineHeight ?? Math.ceil(size * 1.5)
  );
}

export function fontWeightFor(
  size: number,
  english: '400' | '500' | '600' | '700',
): '400' | '500' | '600' | '700' {
  if (currentLanguage() !== 'zh-Hans') return english;
  const weight =
    Object.values(presentation.localeTypography['zh-Hans']).find((role) => role.size === size)
      ?.weight ?? 400;
  return String(size <= 16 && english !== '400' ? 500 : weight) as '400' | '500' | '600';
}

/** Inline text and input probes use the same installed faces as the semantic roles. */
export function textMetrics(size: number, scale: number, weight: string = '400') {
  const strong = weight !== '400';
  return {
    fontFamily: strong
      ? presentation.contained.type.action.family
      : presentation.contained.type.body.family,
    // The bundled instances are already weighted. Avoid synthetic bold.
    fontWeight:
      currentLanguage() === 'zh-Hans'
        ? fontWeightFor(size, strong ? '500' : '400')
        : ('400' as const),
    ...(currentLanguage() === 'zh-Hans'
      ? { lineHeight: lineHeightFor(size) * scale, letterSpacing: 0 }
      : {}),
  };
}
