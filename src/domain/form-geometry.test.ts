import { expect, it } from 'vitest';
import { inlineKeyboardActions, revealRange } from './form-geometry';
it('reveals a lower caret without subtracting the sibling footer twice', () => {
  expect(revealRange(410, 430, 100, 300, 100, 1000)).toBe(142);
  expect(revealRange(180, 200, 100, 300, 100, 1000)).toBe(100);
});
it('handles upward selections and clamps to reachable content', () => {
  expect(revealRange(80, 96, 100, 300, 100, 1000)).toBe(68);
  expect(revealRange(800, 830, 100, 300, 100, 500)).toBe(200);
});
it('keeps the unit choices and label visible when the whole field fits', () => {
  const group = { inputCenter: 56, height: 140 };
  // The caret is visible, but the unit choices would be behind Done.
  expect(revealRange(320, 340, 100, 300, 0, 800, group)).toBe(26);
  expect(revealRange(130, 150, 100, 300, 80, 800, group)).toBe(52);
  // Stacked units or a short keyboard viewport must never displace the caret.
  expect(revealRange(160, 180, 100, 100, 0, 800, group)).toBe(0);
  expect(revealRange(204, 224, 100, 100, 0, 800, group)).toBe(36);
});
it('keeps an input row available when an IME banner would leave only Save', () => {
  expect(inlineKeyboardActions(false, true, 0, 78)).toBe(true);
  expect(inlineKeyboardActions(true, true, 78, 78)).toBe(true);
  expect(inlineKeyboardActions(true, true, 140, 78)).toBe(true);
  expect(inlineKeyboardActions(true, true, 168, 78)).toBe(false);
  expect(inlineKeyboardActions(false, true, 90, 78)).toBe(false);
  expect(inlineKeyboardActions(true, false, undefined, 78)).toBe(false);
});
it('reserves the input before a keyboard banner consumes the remaining space', () => {
  expect(inlineKeyboardActions(false, true, 360, 80, 362)).toBe(true);
  expect(inlineKeyboardActions(false, true, 124, 80, 70)).toBe(true);
  expect(inlineKeyboardActions(false, true, 124, 80, 40)).toBe(false);
  expect(inlineKeyboardActions(true, true, 204, 80, 70)).toBe(true);
  expect(inlineKeyboardActions(true, true, 204, 80, 0)).toBe(false);
});
