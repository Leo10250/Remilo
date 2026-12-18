import { describe, expect, it } from 'vitest';
import { agendaScheduleFit, type ScheduleMeasurement } from './agenda-fit';
import { presentation } from '../ui/atmosphere.generated';

const layout = presentation.contained.layout;
const samples: { measurement?: ScheduleMeasurement }[] = [
  {},
  { measurement: 'original' },
  { measurement: 'refined' },
  {},
];
const reserved = layout.control + layout.railGap + layout.railWidth + layout.cardInset * 2;
const clearance = layout.nextHalo + 6;
const standard = { clockInset: layout.clockInset, titleGap: layout.railGap };

describe('contained Agenda schedule fit', () => {
  it('uses the original alignment boundary while releasing the measured period width', () => {
    const widths = [140, 88, 79, 45];
    const boundary = layout.titleMin + 88 + clearance + reserved;
    expect(agendaScheduleFit(boundary - 1, samples, widths)).toEqual({
      aligned: false,
      column: 79 + clearance,
      ...standard,
    });
    for (const available of [boundary, boundary + 1, 600])
      expect(agendaScheduleFit(available, samples, widths)).toEqual({
        aligned: true,
        column: 79 + clearance,
        ...standard,
      });
  });

  it('retains shared label width for a prior-year date and scales the title reservation', () => {
    const widths = [180, 88, 79, 95];
    const boundary = 180 + 95 + clearance + reserved;
    expect(agendaScheduleFit(boundary - 1, samples, widths).aligned).toBe(false);
    expect(agendaScheduleFit(boundary, samples, widths)).toEqual({
      aligned: true,
      column: 95 + clearance,
      ...standard,
    });
  });

  it('uses the larger measured width for fit if the refined clock is unexpectedly wider', () => {
    const widths = [140, 88, 91, 45];
    const boundary = layout.titleMin + 91 + clearance + reserved;
    expect(agendaScheduleFit(boundary - 1, samples, widths).aligned).toBe(false);
    expect(agendaScheduleFit(boundary, samples, widths).aligned).toBe(true);
  });

  it('retains the original formula for plain measurements and the minimum column', () => {
    const plain = [{}, {}, {}];
    for (const measured of [30, 60, 91]) {
      const column = Math.max(layout.clockMin, measured + clearance);
      const boundary = layout.titleMin + column + reserved;
      const widths = [140, measured, 24];
      expect(agendaScheduleFit(boundary - 1, plain, widths)).toEqual({
        column,
        aligned: false,
        ...standard,
      });
      expect(agendaScheduleFit(boundary, plain, widths)).toEqual({
        column,
        aligned: true,
        ...standard,
      });
    }
  });

  it('waits for a complete valid measurement', () => {
    for (const widths of [undefined, [], [140, 88], [140, 88, 0, 45], [140, 88, NaN, 45]])
      expect(agendaScheduleFit(600, samples, widths)).toEqual({
        column: layout.clockMin,
        aligned: false,
        ...standard,
      });
  });

  it('matches the 24-hour title position while centering the wider English clock', () => {
    const withReference = [...samples, { measurement: 'reference' } as const];
    const original = 88;
    const compactClock = 76;
    const clock24 = 62;
    const widths = [140, original, compactClock, 45, clock24];
    const boundary = layout.titleMin + original + clearance + reserved;
    expect(agendaScheduleFit(boundary - 1, withReference, widths).aligned).toBe(false);
    const compact = agendaScheduleFit(boundary, withReference, widths);
    const reference = agendaScheduleFit(
      boundary,
      [{}, { measurement: 'clock' }, {}],
      [140, clock24, 45],
    );
    expect(compact).toEqual({ column: 92, aligned: true, clockInset: 0, titleGap: 12 });
    expect(compact.column + compact.titleGap + compact.clockInset).toBe(
      reference.column + reference.titleGap + reference.clockInset,
    );
    expect((compact.column - compactClock) / 2).toBe(8);
  });

  it('centers the full-size Chinese time with symmetric clearance and a wider column', () => {
    const chinese = [{}, { measurement: 'clock' }, { measurement: 'reference' }, {}] as const;
    const chineseClock = 91;
    const widths = [140, chineseClock, 63, 45];
    const boundary = layout.titleMin + chineseClock + clearance + reserved;
    const fit = agendaScheduleFit(boundary, chinese, widths);
    expect(fit).toEqual({ column: 107, clockInset: 0, titleGap: 12, aligned: true });
    expect((fit.column - chineseClock) / 2).toBe(8);
    expect(chineseClock + clearance + layout.clockInset + layout.railGap).toBe(
      fit.column + fit.titleGap + 14,
    );
    expect(agendaScheduleFit(boundary - 1, chinese, widths).aligned).toBe(false);
  });

  it('accounts for captions in both formats and ignores a wider reference when it would grow the card', () => {
    const withReference = [...samples, { measurement: 'reference' } as const];
    expect(agendaScheduleFit(500, withReference, [140, 88, 76, 95, 62])).toEqual({
      column: 121,
      aligned: true,
      clockInset: 0,
      titleGap: layout.railGap,
    });
    expect(agendaScheduleFit(500, withReference, [140, 88, 76, 45, 110])).toEqual({
      column: 96,
      aligned: true,
      ...standard,
    });
  });
});
