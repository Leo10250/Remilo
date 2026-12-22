import { expect, it } from 'vitest';
import { allDayAlertDate, civilAt, mergeCivil, pickerCivil } from './time';
it('projects the selected zone across civil-day boundaries', () => {
  const instant = Date.parse('2026-10-05T02:30:00Z');
  expect(civilAt(instant, 'America/Los_Angeles')).toBe('2026-10-04T19:30:00');
  expect(civilAt(instant, 'Asia/Tokyo')).toBe('2026-10-05T11:30:00');
});
it('omits an all-day alert date only when the reminder zone puts both instants on the same day', () => {
  const event = Date.parse('2026-11-01T07:00:00Z');
  const zone = 'America/Los_Angeles';
  // This local day lasts 25 hours. The late alert falls on the next UTC date.
  const late = Date.parse('2026-11-02T07:30:00Z');
  expect(allDayAlertDate(event, late, zone)).toBe('sameDay');
  expect(allDayAlertDate(event, late, 'UTC')).toBe('otherDay');
  expect(allDayAlertDate(event, event - 1, zone)).toBe('otherDay');
  expect(allDayAlertDate(event, Date.parse('2025-11-01T16:00:00Z'), zone)).toBe('otherYear');
});
it('uses picker offset instead of the host timezone, and merges only the edited parts', () => {
  expect(pickerCivil(Date.parse('2026-11-01T09:30:00Z'), -480)).toBe('2026-11-01T01:30:00');
  expect(mergeCivil('2026-10-05T09:45:12', '2026-10-08T12:00:00', 'date')).toBe(
    '2026-10-08T09:45:12',
  );
  expect(mergeCivil('2026-10-05T09:45:12', '2026-10-08T14:20:00', 'time')).toBe(
    '2026-10-05T14:20:00',
  );
});
