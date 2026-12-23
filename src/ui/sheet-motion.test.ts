import { expect, it } from 'vitest';
import { exitProgress, sheetExit, sheetMotion } from './sheet-motion';

it('starts at the release position, matches downward speed and clears the bottom monotonically', () => {
  for (const remaining of [1, 35, 120, 350, 680, 1050]) {
    for (const velocity of [-420, 0, 100, 850, 1650, 9000]) {
      const { duration, slope } = sheetExit(remaining, velocity);
      expect(duration).toBeGreaterThan(0);
      expect(duration).toBeLessThanOrEqual(sheetMotion.maxExitMs);
      expect((slope * remaining * 1000) / duration).toBeCloseTo(Math.max(0, velocity));
      const samples = Array.from({ length: 101 }, (_, index) => exitProgress(index / 100, slope));
      expect(samples[0]).toBe(0);
      expect(samples[100]).toBeCloseTo(1);
      expect(samples.every((p, i) => !i || p > samples[i - 1])).toBe(true);
    }
  }
});

it('uses less time for a faster flick or shorter remaining travel', () => {
  const normal = sheetExit(300, 200);
  expect(sheetExit(300, 1500).duration).toBeLessThan(normal.duration);
  expect(sheetExit(140, 200).duration).toBeLessThan(normal.duration);
  expect(sheetExit(700, 200).duration).toBeGreaterThan(normal.duration);
});

it('does not restart an exit when the sheet is already offscreen', () => {
  expect(sheetExit(0, 0)).toEqual({ duration: 0, slope: 0 });
  expect(sheetExit(-50, 1100)).toEqual({ duration: 0, slope: 0 });
});
