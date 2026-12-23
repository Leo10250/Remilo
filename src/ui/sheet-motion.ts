/** Physical travel is measured in layout points, independent of display density. */
export const sheetMotion = {
  enterMs: 245,
  returnMs: 205,
  maxExitMs: 255,
};

export function sheetExit(travel: number, velocityY: number) {
  'worklet';
  const distance = Math.max(0, travel);
  const speed = Math.max(0, velocityY);
  const base = Math.min(sheetMotion.maxExitMs, 195 + 0.27 * (distance - 300));
  const flick = Math.min(1, Math.max(0, (speed - 300) / 700));
  const duration = Math.min(
    base * Math.min(1, Math.sqrt(distance / 110)) * (1 - 0.32 * flick),
    // Bound the slope by shortening the remaining flight, never by reversing it.
    speed ? (1950 * distance) / speed : Infinity,
  );
  return { duration, slope: distance ? (speed * duration) / (1000 * distance) : 0 };
}

/** Hermite interpolation matches the finger at release and keeps moving past the edge. */
export function exitProgress(t: number, slope: number) {
  'worklet';
  const end = 1.24;
  return t * (slope + t * (3 - 2 * slope - end + t * (slope + end - 2)));
}
