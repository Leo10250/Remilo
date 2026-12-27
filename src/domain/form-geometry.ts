/** Window/viewport coordinates are dp. The footer is a sibling, already reserved. */
export function revealRange(
  top: number,
  bottom: number,
  viewportTop: number,
  viewportHeight: number,
  offset: number,
  contentHeight: number,
  group?: { height: number; inputCenter: number },
) {
  const padding = 12,
    availableBottom = viewportTop + viewportHeight - padding;
  // A centered, single-line input can share its reveal with its label and
  // inline choices. If they cannot fit together, always prioritize the caret.
  if (group && group.height + 2 * padding <= viewportHeight) {
    const start = (top + bottom) / 2 - group.inputCenter;
    if (start <= top && start + group.height >= bottom) {
      top = start;
      bottom = start + group.height;
    }
  }
  const delta =
    bottom > availableBottom
      ? bottom - availableBottom
      : top < viewportTop + padding
        ? top - viewportTop - padding
        : 0;
  return Math.max(0, Math.min(offset + delta, Math.max(0, contentHeight - viewportHeight)));
}

/** Avoid switching back and forth at the boundary while the IME is animating. */
export function inlineKeyboardActions(
  inline: boolean,
  imeVisible: boolean,
  viewportHeight: number | undefined,
  footerHeight: number,
  insetGrowth = 0,
) {
  if (!imeVisible) return false;
  if (viewportHeight == null) return inline;
  // A zero-height layout can drop Android input focus even if the next
  // frame restores the field. Account only for the *new* part of the inset.
  const height = viewportHeight - insetGrowth;
  if (!inline) return height < 56;
  return !footerHeight || height - footerHeight <= 72;
}
