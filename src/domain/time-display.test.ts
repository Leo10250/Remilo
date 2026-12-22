import { describe, expect, it } from 'vitest';
import {
  agendaClock,
  keepClockTogether,
  agendaClockSamples,
  agendaClockText,
  agendaUses12HourClock,
  displayClock,
  repeatBoundaryDate,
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
import { confirmLanguage, currentLanguage, type SupportedLanguage } from '../localization';

it('labels a following edit by the original civil day in either language', () => {
  expect(repeatBoundaryDate('2026-12-22T23:00:00', 'en')).toBe('Dec 22');
  expect(repeatBoundaryDate('2026-12-22T00:00', 'zh-Hans')).toBe('12月22日');
});

describe('Agenda primary clock', () => {
  const day = Date.UTC(2026, 9, 10);
  // ICU can expose a narrow nonbreaking space in parts and an ordinary
  // space in format(). Compare the clock content while testing no-break spacing separately.
  const comparable = (text: string) => text.replaceAll(/[ \u00a0\u202f]/g, '\u00a0');

  it.each([
    ['en-US', 'en'],
    ['en-GB', 'en'],
    ['zh-Hans-CN', 'zh-Hans'],
  ] as const)(
    'preserves every minute and period placement in %s',
    (localeTag, resolvedLanguage) => {
      for (const uses24HourClock of [false, true]) {
        const options = { localeTag, resolvedLanguage, uses24HourClock };
        expect(agendaUses12HourClock(options)).toBe(!uses24HourClock);
        const samples = agendaClockSamples(options);
        expect(samples.map((clock) => comparable(agendaClockText(clock)))).toEqual(
          scheduleClockSamples(options).map(comparable),
        );
        expect(samples.length).toBeLessThanOrEqual(4);
        for (let minute = 0; minute < 1440; minute++) {
          const instant = day + minute * 60_000;
          const clock = agendaClock(instant, 'UTC', options);
          expect(comparable(agendaClockText(clock))).toBe(
            comparable(displayClock(instant, 'UTC', options)),
          );
          expect(agendaClockText(clock)).not.toContain(' ');
          if (resolvedLanguage === 'zh-Hans' || uses24HourClock) {
            expect(clock).toBe(displayClock(instant, 'UTC', options).replaceAll(' ', '\u00a0'));
          } else {
            expect(typeof clock).not.toBe('string');
            if (typeof clock === 'string') throw new Error('Missing English period');
            const expectedPeriod = new Intl.DateTimeFormat(localeTag, {
              hour: 'numeric',
              minute: '2-digit',
              hourCycle: 'h12',
              timeZone: 'UTC',
            })
              .formatToParts(instant)
              .find((part) => part.type === 'dayPeriod')?.value;
            expect(clock.slice(-2)).toEqual([
              { kind: 'periodGap', text: '\u00a0' },
              { kind: 'period', text: expectedPeriod },
            ]);
          }
          const sample =
            typeof clock === 'string'
              ? scheduleWidthSample(clock)
              : clock.map(({ kind, text }) => ({ kind, text: scheduleWidthSample(text) }));
          expect(samples).toContainEqual(sample);
        }
      }
    },
  );

  it('follows confirmed interface language and locale-default clock when observations omit them', () => {
    const previous = currentLanguage();
    try {
      for (const [localeTag, language] of [
        ['en-US', 'en'],
        ['zh-Hans-CN', 'zh-Hans'],
        ['en-GB', 'en'],
      ] as [string, SupportedLanguage][]) {
        confirmLanguage(language);
        const options = { localeTag };
        const clock = agendaClock(day, 'UTC', options);
        const uses12HourClock = new Intl.DateTimeFormat(localeTag, {
          hour: 'numeric',
        }).resolvedOptions().hour12;
        expect(agendaUses12HourClock(options)).toBe(uses12HourClock);
        expect(comparable(agendaClockText(clock))).toBe(
          comparable(displayClock(day, 'UTC', options)),
        );
        expect(typeof clock === 'string').toBe(localeTag !== 'en-US');
      }
    } finally {
      confirmLanguage(previous);
    }
  });

  it('keeps converted instants and the full formatter output at DST and date boundaries', () => {
    const options = { localeTag: 'en-US', resolvedLanguage: 'en', uses24HourClock: false } as const;
    for (const at of [
      Date.parse('2026-11-01T08:30:00Z'),
      Date.parse('2026-11-01T09:30:00Z'),
      Date.parse('2027-01-01T03:00:00Z'),
      Date.parse('2026-03-08T10:00:00Z'),
    ]) {
      for (const zone of ['America/Los_Angeles', 'Asia/Shanghai']) {
        expect(comparable(agendaClockText(agendaClock(at, zone, options)))).toBe(
          comparable(displayClock(at, zone, options)),
        );
      }
    }
  });
});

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
    expect(completionHint({ mode: 'Notification', deliveryState: 'Pending' })).toMatch(/cancel/i);
    expect(completionHint({ mode: 'Alarm', deliveryState: 'Alerting' })).toMatch(
      /stop the current alert/i,
    );
    expect(completionHint({ mode: 'Alarm', deliveryState: 'TimedOut' })).not.toMatch(
      /cancel|stop/i,
    );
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

it('keeps the entire day period attached at either end of a clock', () => {
  expect(keepClockTogether('Today · 1:30 PM')).toBe('Today · 1:30\u00a0PM');
  expect(keepClockTogether('今天 · 下午1:30')).toBe('今天 · 下\u2060午\u20601:30');
  expect(keepClockTogether('13:30')).toBe('13:30');
  expect(keepClockTogether('12月23日周六 13:35')).toBe('12月23日周\u2060六 13:35');
});

it('allows upcoming dates to wrap before a complete clock', () => {
  expect(keepClockTogether('Dec 22, 6:00 PM')).toBe('Dec 22, 6:00\u00a0PM');
  expect(keepClockTogether('周二 上午8:00')).toBe('周\u2060二 上\u2060午\u20608:00');
  expect(keepClockTogether('Dec 22, 18:00')).toBe('Dec 22, 18:00');
});
