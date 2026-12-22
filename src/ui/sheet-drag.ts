/** Decide once, before the native scroll view takes the drag. */
export function sheetDragDirection(dx: number, dy: number) {
  'worklet';
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return 'pending';
  return dy > Math.abs(dx) ? 'pull' : 'scroll';
}

/** Distances are in layout points, velocity in points per second. */
export function shouldDismissSheet(
  {
    translationX,
    translationY,
    velocityY,
  }: {
    translationX: number;
    translationY: number;
    velocityY: number;
  },
  success: boolean,
) {
  'worklet';
  if (!success || translationY <= Math.abs(translationX) || velocityY < -500) return false;
  return translationY >= 80 || (translationY >= 32 && velocityY >= 850);
}
