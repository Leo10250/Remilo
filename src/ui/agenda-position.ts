export type AgendaAnchor = { id: string; within: number };
export type AgendaFrame = { y: number; height: number };

export function agendaAnchor(offset: number, frames: ReadonlyMap<string, AgendaFrame>) {
  for (const [id, { y, height }] of frames) {
    if (y <= offset && offset < y + height) return { id, within: offset - y };
  }
  return null;
}

/** A virtualized list can report a short first batch before the saved row fits. */
export function agendaPosition(
  offset: number,
  anchor: AgendaAnchor | null,
  frames: ReadonlyMap<string, AgendaFrame>,
  lastRow: string | undefined,
  viewport: number,
  content: number,
) {
  const frame = anchor && frames.get(anchor.id);
  const target =
    anchor && frame ? frame.y + Math.min(anchor.within, Math.max(0, frame.height - 1)) : offset;
  const limit = Math.max(0, content - viewport);
  const end = !lastRow || frames.has(lastRow);
  return {
    y: Math.min(target, limit),
    settled: (!anchor || !!frame) && (target <= limit + 1 || end),
  };
}
