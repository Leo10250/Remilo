import { expect, it } from 'vitest';
import { atmosphereColors, floatingColors, textSelection } from '../ui/colors';
import { presentation } from '../ui/atmosphere.generated';
import { headerSurfaceOpacity } from '../ui/header-transition';
// Approved resting pairs. Keep these expectations independent of the generator.
// canvas, surface, ink, supporting, boundary, primary, onPrimary, track, selected row
const approved = {
  'plain-light': '#F7F7F7 #FFFFFF #191A1C #5E6166 #74787E #006F6B #FFFFFF #E6F3F1 #C9ECE6',
  'plain-dark': '#141518 #232529 #F1F2F4 #C0C5CD #959DA7 #71D9CB #003832 #294542 #294542',
  'sunrise-light': '#FFF9F2 #FFFFFF #251E1A #66564B #856B5B #A83F0C #FFFFFF #FFF2E5 #FFE4CD',
  'sunrise-dark': '#191716 #282422 #F9EFE7 #C8B8AB #A58C7A #FFB77F #442008 #523E30 #523E30',
  'sky-light': '#F5FAFF #FFFFFF #172331 #4E6173 #637B90 #175BC4 #FFFFFF #EBF4FE #DBEBFF',
  'sky-dark': '#141D27 #202C38 #EAF2FC #B6C6D8 #829BB6 #9CCAFF #092D53 #34485F #34485F',
  'evening-light': '#FEF7FA #FFFFFF #2B1D2A #6D5265 #87687E #7F3968 #FFFFFF #FCEEF4 #F9DEEB',
  'evening-dark': '#201820 #302330 #FAEDF6 #D3BACD #AD8CA5 #EEB1D6 #44203A #543B50 #543B50',
  'night-light': '#F9F7FF #FFFFFF #241F40 #5B5576 #786D9A #53409C #FFFFFF #F2EFFE #E6DFFF',
  'night-dark': '#19162E #2A2544 #F3EEFF #C7C0E0 #AA9ECD #C6B8FF #2F225D #473C6C #473C6C',
};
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

function over(foreground: string, background: string) {
  const [r, g, b, alpha] = channels(foreground);
  const rgb = channels(background);
  return (
    '#' +
    [r, g, b]
      .map((c, i) =>
        Math.round((c * alpha + rgb[i] * (255 - alpha)) / 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

it.each(['sunrise', 'sky', 'evening', 'night', 'plain'] as const)(
  '%s floating controls keep text and focus legible over both ends of the header and dock',
  (scene) => {
    for (const brightness of ['light', 'dark'] as const) {
      const p = atmosphereColors(scene, brightness);
      const floating = floatingColors(p);
      const selection = textSelection(p);
      for (const field of [p.background, p.surface, p.sheetRow]) {
        expect(contrast(p.ink, over(selection.selectionColor, field))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(selection.cursorColor, field)).toBeGreaterThanOrEqual(3);
        expect(contrast(selection.selectionHandleColor, field)).toBeGreaterThanOrEqual(3);
      }
      for (const backdrop of [p.background, floating.top, p.surface]) {
        const control = over(floating.surface, backdrop);
        for (const ink of [p.ink, p.muted, p.accent]) {
          expect(contrast(ink, backdrop)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(ink, control)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(p.focus, control)).toBeGreaterThanOrEqual(3);
      }
      // The continuation can put any scrolling pixel under an unselected tab or dock label.
      for (const backdrop of ['#000000', '#ffffff']) {
        const control = over(floating.overContent, backdrop);
        expect(contrast(p.ink, over(selection.selectionColor, control))).toBeGreaterThanOrEqual(
          4.5,
        );
        for (const ink of [p.ink, p.muted, p.accent])
          expect(contrast(ink, control)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.focus, control)).toBeGreaterThanOrEqual(3);
      }
    }
  },
);

it.each(['sunrise', 'sky', 'evening', 'night', 'plain'] as const)(
  '%s body, supporting, status and actions meet 4.5:1 in both brightness modes',
  (scene) => {
    for (const mode of ['light', 'dark'] as const) {
      const palette = atmosphereColors(scene, mode);
      for (const background of [
        'background',
        'surface',
        'soft',
        'selectedSurface',
        'sheetRow',
      ] as const) {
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
      for (const adjacent of [
        palette.surface,
        palette.background,
        palette.soft,
        palette.selectedSurface,
      ]) {
        expect(contrast(palette.outline, adjacent), 'control boundary').toBeGreaterThanOrEqual(3);
      }
      const p = palette;
      expect(
        [
          p.background,
          p.surface,
          p.ink,
          p.muted,
          p.outline,
          p.accent,
          p.accentInk,
          p.track,
          p.selectedSurface,
        ].join(' '),
      ).toBe(approved[`${scene}-${mode}`]);
      expect(p.sheetRow).toBe(p.surface);
      expect(p.track).toBe(p.soft);
      const [page, card, track, option] = [p.background, p.surface, p.track, p.selectedSurface].map(
        luminance,
      );
      if (mode === 'light') {
        expect(card).toBeGreaterThan(page);
        expect(page).toBeGreaterThan(track);
        expect(track).toBeGreaterThan(option);
      } else {
        expect(page).toBeLessThan(card);
        expect(card).toBeLessThan(track);
        expect(option).toBe(track);
      }
      expect(contrast(p.onPrimaryPressed, p.primaryPressed)).toBeGreaterThanOrEqual(4.5);
      expect(p.primaryPressed).not.toBe(p.accent);
      for (const [base, press] of [
        [p.surface, p.tonalPressed],
        [p.track, p.trackPressed],
        [p.background, p.canvasPressed],
        [p.selectedSurface, p.selectedPressed],
      ]) {
        expect(contrast(base, press)).toBeGreaterThanOrEqual(1.15);
        expect(contrast(p.pressedOutline, press)).toBeGreaterThanOrEqual(3);
        expect(contrast(p.focus, press)).toBeGreaterThanOrEqual(3);
        for (const ink of Object.values(p.tonalPressedInk))
          expect(contrast(ink, press)).toBeGreaterThanOrEqual(4.5);
      }
      for (const ink of [p.muted, p.warning])
        expect(contrast(ink, p.count)).toBeGreaterThanOrEqual(4.5);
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
