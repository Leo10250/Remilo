import { presentation } from '../ui/atmosphere.generated';

// Available width is measured inside the safe area. Reserve the empty Add
// slot too, so changing peers never moves a destination under the pointer.
export function rootLabelWidths(available: number, widths?: readonly number[]) {
  if (
    !Number.isFinite(available) ||
    widths?.length !== 3 ||
    widths.some((width) => !Number.isFinite(width) || width <= 0)
  )
    return undefined;
  const { gutter, dockHeight, dockGap, dockPadding, control } = presentation.contained.layout;
  const room = available - 2 * (gutter + dockPadding) - dockHeight - dockGap;
  // Three units of padding and a two-unit focus border on each side.
  const labels = widths.map((width) => Math.max(control, Math.ceil(width) + 10));
  return labels.reduce((total, width) => total + width, 0) <= room ? labels : undefined;
}
