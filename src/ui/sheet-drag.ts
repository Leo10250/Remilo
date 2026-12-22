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
