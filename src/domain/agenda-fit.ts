import { presentation } from '../ui/atmosphere.generated';

export type ScheduleMeasurement = 'original' | 'refined' | 'clock' | 'reference';

/** The first sample measures a usable title. Remaining samples bound the schedule column. */
export function agendaScheduleFit(
  available: number,
  samples: readonly { measurement?: ScheduleMeasurement }[],
  widths?: readonly number[],
) {
  const layout = presentation.contained.layout;
  if (
    !widths?.length ||
    widths.length !== samples.length ||
    widths.some((width) => !Number.isFinite(width) || width <= 0)
  )
    return {
      column: layout.clockMin,
      aligned: false,
      clockInset: layout.clockInset,
      titleGap: layout.railGap,
    };

  let original = 0;
  let visible = 0;
  let reference = 0;
  let hasReference = false;
  for (let index = 1; index < samples.length; index++) {
    const width = widths[index];
    switch (samples[index].measurement) {
      case 'original':
        original = Math.max(original, width);
        break;
      case 'refined':
        visible = Math.max(visible, width);
        break;
      case 'reference':
        hasReference = true;
        reference = Math.max(reference, width);
        break;
      case 'clock':
        original = Math.max(original, width);
        visible = Math.max(visible, width);
        break;
      default:
        // Dates, Next and All day are common to both hour cycles.
        original = Math.max(original, width);
        visible = Math.max(visible, width);
        reference = Math.max(reference, width);
    }
  }
  const clearance = layout.nextHalo + 6;
  const column = Math.max(layout.clockMin, visible + clearance);
  const originalColumn = Math.max(layout.clockMin, original + clearance);
  const titleRoom = Math.max(layout.titleMin, widths[0]);
  const reserved = titleRoom + layout.control + layout.railWidth + layout.cardInset * 2;
  const boundary = Math.max(originalColumn, column) + layout.railGap + reserved;
  const aligned = available >= boundary;
  if (!aligned || !hasReference)
    return { column, aligned, clockInset: layout.clockInset, titleGap: layout.railGap };

  // Spend the old leading inset on the centered lane first. If the clock
  // needs a little more room on both sides of the halo, borrow it from the title gap.
  const referenceLane = Math.max(layout.clockMin, reference + clearance) + layout.clockInset;
  const centeredLane = Math.max(referenceLane, visible + layout.nextHalo + 2);
  const titleGap = Math.max(layout.railGapMin, layout.railGap - (centeredLane - referenceLane));
  if (centeredLane + titleGap - layout.clockInset > column + layout.railGap)
    return { column, aligned, clockInset: layout.clockInset, titleGap: layout.railGap };

  return { column: centeredLane, aligned, clockInset: 0, titleGap };
}
