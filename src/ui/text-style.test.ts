import { it, expect } from 'vitest';
import { containedTextStyle } from './text-style';
import { presentation } from './atmosphere.generated';
import { textMetrics } from './tokens';

it('uses the same family at larger sizes and keeps Han line spacing for mixed-script cards', () => {
  for (const role of ['sheet', 'heading', 'detail', 'label', 'value', 'action', 'body'] as const) {
    const spec = presentation.contained.type[role];
    const enlarged = containedTextStyle(role, 1.8, false);
    expect(enlarged).toMatchObject({
      fontSize: spec.size * 1.8,
      lineHeight: spec.lineHeight * 1.8,
      fontFamily: spec.family,
    });
    expect(containedTextStyle(role, 1.8, true)).toMatchObject({
      fontFamily: enlarged.fontFamily,
      lineHeight: spec.hanLineHeight * 1.8,
      fontWeight: spec.hanWeight,
    });
  }
  const { sheet, heading, label, value, action } = presentation.contained.type;
  expect(sheet.size).toBeGreaterThan(heading.size);
  expect(heading.size).toBeGreaterThan(label.size);
  expect(label.size).toBeGreaterThan(value.size);
  expect(textMetrics(16, 1).fontFamily).toBe(label.family);
  expect(textMetrics(16, 1, '600').fontFamily).toBe(action.family);
});
