export const shortDays = [
  'routine_short_mon',
  'routine_short_tue',
  'routine_short_wed',
  'routine_short_thu',
  'routine_short_fri',
  'routine_short_sat',
  'routine_short_sun',
] as const;

export function weekdayLayout(width: number, scale: number) {
  const fits = scale <= 1.2 && Math.floor(width) >= 7 * 48 + 6 * 2;
  return fits ? { counts: [7], gap: 2 } : { counts: [4, 3], gap: 4 };
}
