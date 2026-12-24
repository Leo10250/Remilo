import { expect, it } from 'vitest';
import { atmosphereColors } from '../ui/colors';
import { presentation } from '../ui/atmosphere.generated';
import { headerSurfaceOpacity } from '../ui/header-transition';
function channels(hex: string) {
  return hex
    .slice(1)
    .match(/../g)!
    .map((part) => parseInt(part, 16));
}
function luminance(hex: string) {
  const rgb = channels(hex)
    .map((part) => part / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
it.each(['sunrise', 'sky', 'evening', 'night', 'plain'] as const)(
  '%s body, supporting, status and actions meet 4.5:1 in both brightness modes',
  (scene) => {
    for (const mode of ['light', 'dark'] as const) {
      const palette = atmosphereColors(scene, mode);
      for (const background of ['background', 'surface', 'soft'] as const) {
        for (const text of ['ink', 'muted', 'accent', 'danger', 'warning', 'success'] as const) {
          expect(
            contrast(palette[text], palette[background]),
            `${text} on ${background}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(palette.accentInk, palette.accent)).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(palette.dangerInk, palette.dangerSurface),
        'destructive button label/icon',
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(palette.dangerInk, palette.dangerPressed),
        'pressed destructive button label/icon',
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.disabledInk, palette.disabledSurface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.inverseInk, palette.inverseSurface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.inverseAction, palette.inverseSurface)).toBeGreaterThanOrEqual(4.5);
      for (const adjacent of [palette.surface, palette.background, palette.soft]) {
        expect(contrast(palette.outline, adjacent), 'control boundary').toBeGreaterThanOrEqual(3);
      }
      if (mode === 'light') {
        // Product separation for white cards and controls, independent of WCAG for essential cues.
        expect(contrast(palette.surface, palette.background)).toBeGreaterThanOrEqual(1.2);
        expect(contrast(palette.surface, palette.soft)).toBeGreaterThanOrEqual(1.3);
      }
    }
  },
);

it.each(['light', 'dark'] as const)('keeps Sky blue and Night violet in %s mode', (mode) => {
  const sky = atmosphereColors('sky', mode);
  const night = atmosphereColors('night', mode);
  for (const role of ['background', 'soft', 'accent'] as const) {
    // Sky leans toward cyan and Night toward red on opposite sides of blue.
    const [skyRed, skyGreen, skyBlue] = channels(sky[role]);
    const [nightRed, nightGreen, nightBlue] = channels(night[role]);
    expect(skyBlue).toBeGreaterThan(skyGreen);
    expect(skyGreen).toBeGreaterThan(skyRed);
    expect(nightBlue).toBeGreaterThan(nightRed);
    expect(nightRed).toBeGreaterThan(nightGreen);
  }
});

it('stable browsing-header foreground retains 4.5:1 throughout the surface blend in all eight pairs', () => {
  for (const [pair, colors] of Object.entries(presentation.pairs)) {
    const canvas = channels(colors.canvas);
    // Each composited channel is monotone in artwork RGB, so black/white bound
    // every artwork pixel; no sampled-image average substitutes for contrast.
    for (const endpoint of [0, 255])
      for (let offset = 0; offset <= 160; offset++) {
        const alpha = headerSurfaceOpacity(offset, 144);
        const background =
          '#' +
          canvas
            .map((channel) =>
              Math.round(channel * alpha + endpoint * (1 - alpha))
                .toString(16)
                .padStart(2, '0'),
            )
            .join('');
        expect(
          contrast(colors.onSurface, background),
          pair + ' offset ' + offset + ' on ' + endpoint,
        ).toBeGreaterThanOrEqual(4.5);
      }
  }
});
it('transparent header scrims retain 4.5:1 text over the full RGB range', () => {
  for (const [pair, header] of Object.entries(presentation.header)) {
    const scrim = channels(header.scrim);
    // With white scrim and dark ink the darkest possible pixel is the limiting
    // case; with black scrim and white ink the lightest pixel is limiting.
    // Intermediate RGB channels lie between these monotone luminance bounds.
    for (const endpoint of [0, 255]) {
      const blended =
        '#' +
        scrim
          .map((channel) =>
            Math.round(channel * header.scrimAlpha + endpoint * (1 - header.scrimAlpha))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      expect(contrast(header.ink, blended), pair + ' header on ' + endpoint).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  }
});
