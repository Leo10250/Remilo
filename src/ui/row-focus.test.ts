import { describe, it, expect } from 'vitest';
import type { View } from 'react-native';
import { RowFocus } from './row-focus';

const control = () => ({}) as View;
const rows = ['first', 'target', 'third', 'last'].map((id) => ({ id }));
describe('row menu focus', () => {
  it('returns to the ring on cancel and the next surviving row on completion', () => {
    const focus = new RowFocus({ current: control() });
    const ring = control(),
      next = control();
    focus.remember('target', 'done', ring);
    focus.remember('target', 'body', control());
    focus.remember('third', 'body', next);
    focus.capture('target', 'done', rows);
    expect(focus.current).toBe(ring);
    focus.removed('target');
    expect(focus.current).toBe(next);
  });
  it('resolves the latest body and overflow by occurrence and ignores recycled nodes', () => {
    const fallback = control(),
      body = control(),
      more = control(),
      replacement = control();
    const focus = new RowFocus({ current: fallback });
    focus.remember('target', 'body', body);
    focus.remember('target', 'more', more);
    focus.capture('target', 'body', rows);
    expect(focus.current).toBe(body);
    focus.capture('target', 'more', rows);
    expect(focus.current).toBe(more);
    focus.remember('target', 'more', null);
    focus.remember('other', 'more', more);
    expect(focus.current).toBe(fallback);
    focus.remember('target', 'more', replacement);
    expect(focus.current).toBe(replacement);
  });
  it('returns to a matching list or Exit search after a rename hides the target', () => {
    const exit = control(),
      next = control();
    const focus = new RowFocus({ current: exit });
    focus.remember('target', 'body', control());
    focus.remember('first', 'body', control());
    focus.remember('third', 'body', next);
    focus.capture('target', 'body', rows.slice(1, 3));
    focus.removed('target');
    expect(focus.current).toBe(next);
    focus.remember('third', 'body', null);
    expect(focus.current).toBe(exit);
  });
  it('skips a confirmed removal before refresh, then prefers following, preceding and screen targets', () => {
    const first = control(),
      last = control(),
      fallback = control();
    const focus = new RowFocus({ current: fallback });
    focus.capture('target', 'more', rows);
    focus.remember('target', 'more', control());
    focus.remember('first', 'body', first);
    focus.remember('last', 'body', last);
    focus.removed('target');
    expect(focus.current).toBe(last);
    focus.remember('last', 'body', null);
    expect(focus.current).toBe(first);
    focus.remember('first', 'body', null);
    expect(focus.current).toBe(fallback);
    const group = { current: control() as View | null };
    focus.captureControl(group);
    expect(focus.current).toBe(group.current);
    group.current = null;
    expect(focus.current).toBeNull();
  });
});
