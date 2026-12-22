import type { Query, QueryClient } from '@tanstack/react-query';
import type { ReminderPage } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

type QueryMatches = (query: Query) => boolean;
const nativeScopes = new Set([
  'reminders',
  'lists',
  'no-list-overdue',
  'capabilities',
  'settings',
  'routines',
  'routine-session',
  'routine-history',
  'routine-menu-session',
  'routine-editor-source',
  'routine-edit-progress',
  'repeat-families',
  'series',
  'series-occurrences',
  'occurrence',
  'agenda-ringing-members',
  'editor-source',
  'diagnostics',
  'schedule-preview',
  'routine-preview',
  'custom-repeat-preview',
  'time-zones',
]);

// Forms copy their seed once. A later visit must not initialize from an earlier
// mount's cached snapshot, even while a read for that record is still in flight.
export function editorSourceKey(
  mount: string,
  scope: 'editor-source' | 'routine-editor-source',
  ...target: (string | undefined)[]
) {
  return [scope, mount, ...target] as const;
}

const nativeQuery: QueryMatches = ({ queryKey }) => nativeScopes.has(String(queryKey[0]));

function projectionDue(query: Query | undefined, now: number) {
  const data = query?.state.data as ReminderPage | { pages: ReminderPage[] } | undefined;
  if (!data) return query?.state.status === 'error';
  const first = 'pages' in data ? data.pages[0] : data;
  return (first?.nextProjectionChangeAtMs ?? 0) <= now;
}

export function timeDependentQuery(now: number, client?: QueryClient): QueryMatches {
  const noList = client?.getQueryCache().find({ queryKey: ['no-list-overdue'] });
  return (query) => {
    switch (query.queryKey[0]) {
      case 'capabilities':
      case 'routine-session':
        return true;
      case 'reminders':
      case 'series-occurrences':
      case 'no-list-overdue':
        return projectionDue(query, now);
      case 'lists':
        return noList?.isActive() === true;
      default:
        return false;
    }
  };
}

/** Native promises cannot be cancelled. Dirty a cached key immediately and let one
 * in-flight read finish before refreshing it. A later change always gets a new pass. */
export class QueryRefresh {
  private pending = new Set<Query>();
  private foreground = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;

  constructor(private client: QueryClient) {}

  setForeground(foreground: boolean) {
    this.foreground = foreground;
    if (foreground) this.schedule();
  }

  request(matches: QueryMatches = nativeQuery) {
    for (const query of this.client.getQueryCache().findAll({ predicate: matches })) {
      query.invalidate();
      this.pending.add(query);
    }
    this.schedule();
  }

  async flush() {
    if (this.running) return this.running;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.running = this.drain();
    try {
      await this.running;
    } finally {
      this.running = undefined;
      this.schedule();
    }
  }

  private schedule() {
    if (this.foreground && this.pending.size && !this.running && this.timer === undefined)
      this.timer = setTimeout(() => void this.flush(), 24);
  }

  private async drain() {
    while (this.foreground && this.pending.size) {
      const batch = this.pending;
      this.pending = new Set();
      await Promise.all(
        [...batch].map(async (query) => {
          if (query.state.fetchStatus === 'paused') return;
          if (query.state.fetchStatus === 'fetching') await query.promise?.catch(() => undefined);
          // A successful older read clears invalidation, including on a newly blurred route.
          query.invalidate();
          if (!this.foreground) {
            this.pending.add(query);
            return;
          }
          await this.client.refetchQueries(
            { predicate: (candidate) => candidate === query, type: 'active' },
            { cancelRefetch: false },
          );
        }),
      );
    }
  }
}

const refreshes = new WeakMap<QueryClient, QueryRefresh>();
export function queryRefresh(client: QueryClient) {
  let refresh = refreshes.get(client);
  if (!refresh) {
    refresh = new QueryRefresh(client);
    refreshes.set(client, refresh);
  }
  return refresh;
}
