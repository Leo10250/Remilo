import { expect, it } from 'vitest';
import { sheetDragDirection, shouldDismissSheet } from './sheet-drag';

it.each([
  [0, 0, 'pending'],
  [3, 5, 'pending'],
  [0, -7, 'scroll'],
  [-10, 7, 'scroll'],
  [10, 10, 'scroll'],
  [2, 7, 'pull'],
  [-14, 30, 'pull'],
] as const)('classifies initial body movement (%i, %i) as %s', (dx, dy, expected) => {
  expect(sheetDragDirection(dx, dy)).toBe(expected);
});

it('accepts a deliberate downward pull or a shorter downward flick', () => {
  expect(shouldDismissSheet({ translationX: 12, translationY: 90, velocityY: 0 }, true)).toBe(true);
  expect(shouldDismissSheet({ translationX: -5, translationY: 40, velocityY: 950 }, true)).toBe(
    true,
  );
});

it.each([
  ['a small movement', 0, 16, 1400],
  ['a short drag', 0, 52, 150],
  ['a sideways drag', -140, 90, 1200],
  ['an upward drag', 0, -120, -800],
  ['a pull reversed before release', 0, 100, -800],
] as const)('keeps the sheet open after %s', (_, translationX, translationY, velocityY) => {
  expect(shouldDismissSheet({ translationX, translationY, velocityY }, true)).toBe(false);
});

it('never treats an interrupted drag as a request to close', () => {
  expect(shouldDismissSheet({ translationX: 0, translationY: 130, velocityY: 900 }, false)).toBe(
    false,
  );
});
