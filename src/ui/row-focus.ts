import type { RefObject } from 'react';
import type { View } from 'react-native';

export type RowEntry = 'body' | 'more' | 'done';

/** Resolve after dismissal, when virtualized rows may have been replaced or removed. */
export class RowFocus {
  readonly body = new Map<string, View>();
  readonly more = new Map<string, View>();
  readonly done = new Map<string, View>();
  private origin?: { id: string | undefined; entry: RowEntry; neighbors: string[] };
  private control?: RefObject<View | null>;

  constructor(private readonly fallback: RefObject<View | null>) {}

  remember(id: string, entry: RowEntry, node: View | null) {
    if (node) this[entry].set(id, node);
    else this[entry].delete(id);
  }

  capture(id: string, entry: RowEntry, rows: readonly { id: string }[]) {
    const index = rows.findIndex((row) => row.id === id);
    this.control = undefined;
    this.origin = {
      id,
      entry,
      neighbors:
        index < 0
          ? []
          : [...rows.slice(index + 1), ...rows.slice(0, index).reverse()].map((row) => row.id),
    };
  }

  removed(id: string) {
    // Native success can precede the query refresh and ref cleanup.
    if (this.origin?.id === id) this.origin = { ...this.origin, id: undefined };
  }

  captureControl(control: RefObject<View | null>) {
    this.origin = undefined;
    this.control = control;
  }

  get current() {
    if (this.origin) {
      const { entry, id, neighbors } = this.origin;
      const target = id === undefined ? undefined : this[entry].get(id);
      if (target) return target;
      for (const neighbor of neighbors) {
        const body = this.body.get(neighbor);
        if (body) return body;
      }
      return this.fallback.current;
    }
    return this.control?.current ?? null;
  }
}
