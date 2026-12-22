import { currentLanguage } from '../localization';
import type { TimeDisplayPreferences } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

export type TimeDisplayOptions = Partial<TimeDisplayPreferences>;

/** A nominal slot is a civil date in the schedule, independent of the device zone. */
export function repeatBoundaryDate(nominalSlot: string, locale = currentLanguage()) {
  return new Date(nominalSlot.slice(0, 10) + 'T00:00:00Z').toLocaleDateString(locale, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
}
/** A late read cannot replace a newer event or outlive its presentation owner. */
export class TimeDisplayObservation {
  private revision = 0;
  private live = true;
  constructor(private changed: (preferences: TimeDisplayPreferences) => void) {}
  update(preferences: TimeDisplayPreferences) {
    ++this.revision;
    if (this.live) this.changed(preferences);
  }
  async refresh(read: () => Promise<TimeDisplayPreferences>) {
    const request = ++this.revision;
    try {
      const next = await read();
      if (this.live && request === this.revision) this.changed(next);
    } catch {
      /* Last observation survives an unavailable read. */
    }
  }
  close() {
    this.live = false;
    ++this.revision;
  }
}
export function clockOptions(options: TimeDisplayOptions = {}): Intl.DateTimeFormatOptions {
  return {
    hour: 'numeric',
    minute: '2-digit',
    ...(options.uses24HourClock == null
      ? {}
      : { hourCycle: options.uses24HourClock ? 'h23' : 'h12' }),
  };
}
export function displayClock(value: number, zoneId?: string, options: TimeDisplayOptions = {}) {
  return new Intl.DateTimeFormat(options.localeTag ?? currentLanguage(), {
    ...clockOptions(options),
    timeZone: zoneId,
  }).format(value);
}

/** Preserve short Chinese weekdays and keep the period with its clock in narrow groups. */
export function keepClockTogether(text: string) {
  return text
    .replace(/周(?=[一二三四五六日天])/g, '周\u2060')
    .replace(/(\d)[ \u202f]+(AM|PM)\b/gi, '$1\u00a0$2')
    .replace(
      /(上午|下午|凌晨|中午|晚上|早上)(?=\d)/g,
      (period) => [...period].join('\u2060') + '\u2060',
    );
}

export type AgendaClockPart = {
  kind: 'clock' | 'period' | 'periodGap';
  text: string;
};
export type AgendaClock = string | readonly AgendaClockPart[];

export function agendaClockText(clock: AgendaClock): string {
  return typeof clock === 'string' ? clock : clock.map(({ text }) => text).join('');
}

export function agendaUses12HourClock(options: TimeDisplayOptions): boolean {
  if (options.uses24HourClock != null) return !options.uses24HourClock;
  return (
    new Intl.DateTimeFormat(
      options.localeTag ?? currentLanguage(),
      clockOptions(options),
    ).resolvedOptions().hour12 === true
  );
}

/** Agenda alone gives English day periods a smaller inline face. */
export function agendaClock(
  value: number,
  zoneId?: string,
  options: TimeDisplayOptions = {},
): AgendaClock {
  const formatter = new Intl.DateTimeFormat(options.localeTag ?? currentLanguage(), {
    ...clockOptions(options),
    timeZone: zoneId,
  });
  const keepTogether = (text: string) => text.replaceAll(' ', '\u00a0');
  if ((options.resolvedLanguage ?? currentLanguage()) !== 'en' || options.uses24HourClock === true)
    return keepTogether(formatter.format(value));

  const formatted = formatter.formatToParts(value);
  const parts: AgendaClockPart[] = [];
  for (const [index, { type, value: text }] of formatted.entries()) {
    const adjacentToPeriod =
      formatted[index - 1]?.type === 'dayPeriod' || formatted[index + 1]?.type === 'dayPeriod';
    // Only a space literal beside the period is tightened. Other literals
    // retain their order and typography, including around a prefixed period.
    const kind =
      type === 'dayPeriod'
        ? 'period'
        : type === 'literal' && adjacentToPeriod && /^[ \u00a0\u202f]+$/.test(text)
          ? 'periodGap'
          : 'clock';
    const segment = kind === 'periodGap' ? '\u00a0' : keepTogether(text);
    const previous = parts[parts.length - 1];
    if (previous?.kind === kind) previous.text += segment;
    else parts.push({ kind, text: segment });
  }
  return parts.some(({ kind }) => kind === 'period') ? parts : agendaClockText(parts);
}

// The bundled proportional Clock and Text faces have their widest digit at
// zero. Preserve the formatter's actual spacing, separators and period glyphs.
export function scheduleWidthSample(text: string) {
  return text.replace(/[0-9]/g, '0').replaceAll(' ', '\u00a0');
}

const clockSampleHours = [9, 10, 21, 22];

export function scheduleClockSamples(options: TimeDisplayOptions) {
  return [
    ...new Set(
      clockSampleHours.map((hour) =>
        scheduleWidthSample(displayClock(Date.UTC(2000, 0, 1, hour, 0), 'UTC', options)),
      ),
    ),
  ];
}

/** Keep the measured spans identical to the visible styled clock. */
export function agendaClockSamples(options: TimeDisplayOptions): AgendaClock[] {
  const samples = new Map<string, AgendaClock>();
  for (const hour of clockSampleHours) {
    const clock = agendaClock(Date.UTC(2000, 0, 1, hour, 0), 'UTC', options);
    const sample =
      typeof clock === 'string'
        ? scheduleWidthSample(clock)
        : clock.map(({ kind, text }) => ({ kind, text: scheduleWidthSample(text) }));
    samples.set(agendaClockText(sample), sample);
  }
  return [...samples.values()];
}
export function displayDateTime(
  value: number,
  zoneId?: string,
  options: TimeDisplayOptions = {},
  full = false,
) {
  return new Intl.DateTimeFormat(options.localeTag ?? currentLanguage(), {
    ...(full ? { weekday: 'short' as const, year: 'numeric' as const } : {}),
    month: 'short',
    day: 'numeric',
    ...clockOptions(options),
    timeZone: zoneId,
  }).format(value);
}
