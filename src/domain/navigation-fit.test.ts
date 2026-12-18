import { describe, expect, it } from 'vitest';
import { rootLabelWidths } from './navigation-fit';
function rootLabelsFit(width: number, labels: number[]) {
  return rootLabelWidths(width, labels) !== undefined;
}
describe('root label fit', () => {
  it('keeps all destinations visible only with readable clearance', () => {
    expect(rootLabelsFit(360, [45, 30, 60, 35])).toBe(true);
    expect(rootLabelsFit(360, [90, 60, 130, 70])).toBe(false);
    expect(rootLabelsFit(720, [90, 60, 130, 70])).toBe(true);
    expect(rootLabelsFit(360, [66, 66, 66, 66])).toBe(false);
    expect(rootLabelWidths(419, [66, 66, 66, 66])).toBeUndefined();
    expect(rootLabelWidths(420, [66, 66, 66, 66])).toEqual([76, 76, 76, 76]);
    expect(rootLabelWidths(421, [66.1, 66, 66, 66])).toEqual([77, 76, 76, 76]);
    expect(rootLabelWidths(420, [66.1, 66, 66, 66])).toBeUndefined();
    expect(rootLabelWidths(360, [45, 30, 60, 35])).toEqual([55, 48, 70, 48]);
    expect(rootLabelsFit(360, [66.1, 66, 66, 66])).toBe(false);
  });
  it('does not resolve from incomplete or unusable measurements', () => {
    expect(rootLabelsFit(360, [30, 40, 50])).toBe(false);
    expect(rootLabelsFit(360, [30, 40, NaN, 50])).toBe(false);
    expect(rootLabelWidths(720)).toBeUndefined();
    for (const invalid of [0, -1, NaN, Infinity]) {
      expect(rootLabelWidths(720, [invalid, 30, 60, 35])).toBeUndefined();
      expect(rootLabelWidths(invalid, [45, 30, 60, 35])).toBeUndefined();
    }
    expect(rootLabelsFit(100, [45, 30, 60, 35])).toBe(false);
  });
});
