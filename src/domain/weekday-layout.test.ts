import { t } from '../localization';
import { it, expect } from 'vitest';
import { shortDays, weekdayLayout } from './weekday-layout';
it('keeps 48 dp per day before admitting all seven onto one line', () => {
  expect(weekdayLayout(348, 1)).toEqual({ counts: [7], gap: 2 });
  expect(weekdayLayout(347.9, 1).counts).toEqual([4, 3]);
  expect(weekdayLayout(358, 1.8).counts).toEqual([4, 3]);
  expect(weekdayLayout(288, 2).counts).toEqual([4, 3]);
});
it('uses unique localized day labels in Monday-first order', () => {
  expect(shortDays.map((key) => t(key, undefined, 'zh-Hans')).join(' ')).toBe(
    '周一 周二 周三 周四 周五 周六 周日',
  );
  expect(shortDays.map((key) => t(key, undefined, 'en')).join(' ')).toBe(
    'Mon Tue Wed Thu Fri Sat Sun',
  );
});
