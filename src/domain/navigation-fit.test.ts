import { describe, expect, it } from 'vitest';
import { rootLabelWidths } from './navigation-fit';
function rootLabelsFit(width: number, labels: number[]) {
  return rootLabelWidths(width, labels) !== undefined;
}
describe('root label fit', () => {
  it('keeps all destinations visible only with readable clearance', () => {
    expect(rootLabelsFit(360, [45, 30, 60])).toBe(true);
    expect(rootLabelsFit(360, [90, 60, 130])).toBe(false);
    expect(rootLabelsFit(720, [90, 60, 130])).toBe(true);
    expect(rootLabelsFit(320, [66, 66, 66])).toBe(false);
    expect(rootLabelWidths(343, [66, 66, 66])).toBeUndefined();
    expect(rootLabelWidths(344, [66, 66, 66])).toEqual([76, 76, 76]);
    expect(rootLabelWidths(345, [66.1, 66, 66])).toEqual([77, 76, 76]);
    expect(rootLabelWidths(344, [66.1, 66, 66])).toBeUndefined();
    expect(rootLabelWidths(360, [45, 30, 60])).toEqual([55, 48, 70]);
    expect(rootLabelsFit(320, [66.1, 66, 66])).toBe(false);
  });
  it('does not resolve from incomplete or unusable measurements', () => {
    expect(rootLabelsFit(360, [30, 40])).toBe(false);
    expect(rootLabelsFit(720, [30, 40, 50, 60])).toBe(false);
    expect(rootLabelsFit(360, [30, 40, NaN, 50])).toBe(false);
    expect(rootLabelWidths(720)).toBeUndefined();
    for (const invalid of [0, -1, NaN, Infinity]) {
      expect(rootLabelWidths(720, [invalid, 30, 60])).toBeUndefined();
      expect(rootLabelWidths(invalid, [45, 30, 60])).toBeUndefined();
    }
    expect(rootLabelsFit(100, [45, 30, 60])).toBe(false);
  });
});
