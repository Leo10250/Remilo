import { describe, expect, it } from 'vitest';
import {
  displayClock,
  scheduleClockSamples,
  scheduleWidthSample,
  TimeDisplayObservation,
} from './time-display';
import { clockPreferenceLabel } from './clock-preferences';
import {
  cardTimingPresentation,
  eventRange,
  spokenDateTime,
  groupTitle,
  completionHint,
} from './presentation';

describe('device clock overrides', () => {
  const day = Date.parse('2026-10-10T00:00:00Z');
  it.each(['en-US', 'zh-Hans-CN'])(
    'bounds real formatted clocks for %s in either clock mode',
    (localeTag) => {
      for (const uses24HourClock of [false, true]) {
        const options = { localeTag, uses24HourClock };
        const samples = scheduleClockSamples(options);
        for (const minutes of [0, 600, 671, 1200, 1439]) {
          const clock = displayClock(day + minutes * 60000, 'UTC', options);
          expect(samples).toContain(scheduleWidthSample(clock));
        }
      }
    },
  );
  it('keeps the native day and speech in one observed zone over midnight and back', () => {
    const instant = Date.parse('2027-01-01T03:00:00Z');
    const item = {
      eventStartMs: instant,
      eventEndMs: instant + 600000,
      dueAtMs: instant,
      alarmAtMs: instant,
      mode: 'Notification' as const,
      deliveryState: 'Scheduled',
    };
    for (const [deviceZoneId, group, clock, year] of [
      ['America/Los_Angeles', '2026-12-31', '19:00', '2026'],
      ['Asia/Shanghai', '2027-01-01', '11:00', '2027'],
      ['America/Los_Angeles', '2026-12-31', '19:00', '2026'],
    ]) {
      const options = { deviceZoneId, uses24HourClock: true, localeTag: 'en-US' };
      expect(groupTitle(group, new Date(instant), deviceZoneId)).toBe('Today');
      const card = cardTimingPresentation(item, instant, { groupKey: group }, options);
      expect(card.timing).toContain(clock);
      expect(card.spokenTiming).toContain(clock);
      expect(card.spokenTiming).toContain(year);
    }
    expect(completionHint({ mode: 'None', deliveryState: 'NoAlert' })).not.toMatch(/cancel/i);
    expect(completionHint({ mode: 'Alarm', deliveryState: 'Scheduled' })).toMatch(/cancel/i);
  });
  it.each([0, 720, 1439])(
    'keeps %i minutes independent of dates and locale defaults',
    (minutes) => {
      const at = day + minutes * 60_000;
      const clock = displayClock(at, 'UTC', { localeTag: 'en-US', uses24HourClock: true });
      expect(clock).toBe(
        `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      );
      expect(clockPreferenceLabel(minutes, 'en-US', { uses24HourClock: true })).toBe(clock);
      expect(displayClock(at, 'UTC', { localeTag: 'en-GB', uses24HourClock: false })).toMatch(
        /AM|PM/i,
      );
    },
  );
  it('preserves full spoken dates, zone conversion and cross-day range while overriding the clock', () => {
    const at = Date.parse('2026-11-01T08:30:00Z'),
      options = { localeTag: 'en-US', uses24HourClock: true };
    expect(displayClock(at, 'America/Los_Angeles', options)).toBe('01:30');
    expect(displayClock(at + 3_600_000, 'America/Los_Angeles', options)).toBe('01:30');
    expect(spokenDateTime(at, 'America/Los_Angeles', options)).toContain('2026');
    expect(spokenDateTime(at, 'America/Los_Angeles', options)).toContain('01:30');
    const item = {
      eventStartMs: day + 23 * 3_600_000,
      eventEndMs: day + 25 * 3_600_000,
      dueAtMs: day,
      alarmAtMs: day,
      zoneId: 'UTC',
      mode: 'None' as const,
    };
    expect(eventRange(item, day, false, options)).toContain('23:00');
    expect(eventRange(item, day, false, options)).toContain('01:00');
    const card = cardTimingPresentation(item, day, { groupKey: '2026-10-10' }, options);
    expect(card.spokenTiming).toContain('2026');
    expect(card.timing).toContain('Tomorrow');
  });
  it('uses Chinese locale and retains locale fallback when no observation exists', () => {
    expect(
      displayClock(day + 18 * 3_600_000, 'UTC', { localeTag: 'zh-CN', uses24HourClock: true }),
    ).toBe('18:00');
    expect(displayClock(day + 18 * 3_600_000, 'UTC', { localeTag: 'en-US' })).toMatch(/6:00.*PM/);
  });
});

describe('device presentation observation lifetime', () => {
  it('retains observations on failure and ignores reads superseded by a device event', async () => {
    const values: boolean[] = [],
      owner = new TimeDisplayObservation((next) => values.push(next.uses24HourClock));
    await owner.refresh(async () => ({ localeTag: 'en-US', uses24HourClock: false }));
    await owner.refresh(async () => {
      throw new Error('Unavailable');
    });
    let resolve!: (value: { localeTag: string; uses24HourClock: boolean }) => void;
    const pending = owner.refresh(
      () =>
        new Promise((next) => {
          resolve = next;
        }),
    );
    owner.update({ localeTag: 'en-US', uses24HourClock: true });
    resolve({ localeTag: 'en-US', uses24HourClock: false });
    await pending;
    expect(values).toEqual([false, true]);
    await owner.refresh(async () => ({ localeTag: 'zh-CN', uses24HourClock: false }));
    expect(values).toEqual([false, true, false]);
    owner.close();
    owner.update({ localeTag: 'en-US', uses24HourClock: true });
    await owner.refresh(async () => ({ localeTag: 'en-US', uses24HourClock: true }));
    expect(values).toEqual([false, true, false]);
  });
});
