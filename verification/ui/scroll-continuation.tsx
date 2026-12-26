import { useIsFocused } from 'expo-router';
import { useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';
import type { ContinuationProps } from '../../src/ui/scroll-continuation';

/** Preview the native strip with inert copies of just the cells crossing it.
 * Keep the real scroll bounds, focus order and virtualized list unchanged. */
export function ScrollContinuation({ above, viewportId, inset, style }: ContinuationProps) {
  const focused = useIsFocused();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current;
    if (!strip || !focused) return;
    let viewport: HTMLElement | null = null;
    let frame: number | undefined;
    let dirty = false;
    const cells = new Map<Element, HTMLElement>();
    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(draw);
    };
    const clear = () => {
      cells.clear();
      strip.replaceChildren();
    };
    const invalidate = () => {
      dirty = true;
      schedule();
    };
    const size = new ResizeObserver(invalidate);
    const changes = new MutationObserver(invalidate);
    const disconnect = () => {
      viewport?.removeEventListener('scroll', schedule);
      changes.disconnect();
      size.disconnect();
      clear();
    };
    function draw() {
      frame = undefined;
      if (!strip) return;
      if (!viewport?.isConnected) {
        disconnect();
        viewport = document.querySelector<HTMLElement>(
          '[data-testid="' + CSS.escape(viewportId) + '"]',
        );
        if (!viewport) {
          changes.observe(document.body, { childList: true, subtree: true });
          return;
        }
        size.observe(strip);
        size.observe(viewport);
        changes.observe(viewport, {
          childList: true,
          subtree: true,
          characterData: true,
          attributeFilter: ['class', 'style'],
        });
        viewport.addEventListener('scroll', schedule, { passive: true });
      }
      const content = viewport.firstElementChild;
      const edge = strip.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const gap = above ? view.top - edge.bottom : edge.top - view.bottom;
      const atEnd = viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight;
      if (
        !content ||
        !view.height ||
        !edge.height ||
        Math.abs(gap) > 1 ||
        Math.abs(view.left - edge.left) > 1 ||
        Math.abs(view.width - edge.width) > 1 ||
        (above ? viewport.scrollTop <= 0 : atEnd)
      ) {
        clear();
        return;
      }
      // Finish layout reads before touching the overlay. Keep copies between
      // scroll events and replace them in one paint when React changes a row.
      const visible = Array.from(content.children, (cell) => ({
        cell,
        rect: cell.getBoundingClientRect(),
      })).filter(({ rect }) => rect.height && rect.bottom > edge.top && rect.top < edge.bottom);
      if (dirty || !strip.style.maskImage) {
        clear();
        dirty = false;
        const half = (edge.height - inset) / 2;
        // Mirror DockGeometry. Past the midpoint even the rounded corners
        // and the space between buttons are completely clear of the list.
        const direction = above ? 'top' : 'bottom';
        const stops = [
          `black ${inset}px`,
          `rgba(0,0,0,.84) ${inset + (half * 8) / 31}px`,
          `rgba(0,0,0,.5) ${inset + half / 2}px`,
          `rgba(0,0,0,.16) ${inset + (half * 23) / 31}px`,
          `transparent ${inset + half}px`,
        ];
        strip.style.maskImage = `linear-gradient(to ${direction}, ${stops.join(', ')})`;
      }
      const stale = new Set(cells.keys());
      for (const { cell, rect } of visible) {
        stale.delete(cell);
        let copy = cells.get(cell);
        if (!copy) {
          copy = cell.cloneNode(true) as HTMLElement;
          for (const el of [copy, ...copy.querySelectorAll('[id],[data-testid]')]) {
            el.removeAttribute('id');
            el.removeAttribute('data-testid');
          }
          cells.set(cell, copy);
          strip.append(copy);
        }
        Object.assign(copy.style, {
          position: 'absolute',
          margin: '0',
          top: rect.top - edge.top + 'px',
          left: rect.left - edge.left + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px',
        });
      }
      for (const cell of stale) {
        cells.get(cell)?.remove();
        cells.delete(cell);
      }
    }
    draw();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      disconnect();
    };
  }, [above, viewportId, inset, focused]);
  if (!focused) return null;
  return (
    <View style={style} pointerEvents="none" aria-hidden>
      <div
        ref={ref}
        inert
        style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
      />
    </View>
  );
}
