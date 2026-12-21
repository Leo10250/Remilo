import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { editorSourceKey, QueryRefresh, timeDependentQuery } from './query-refresh';

describe('native query refresh', () => {
  it('checks visible list counts even after another read has advanced the No list clock', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const queryKey = ['no-list-overdue'];
    const data = { nextProjectionChangeAtMs: 2000 };
    client.setQueryData(queryKey, data);
    client.setQueryData(['lists'], []);
    const observer = new QueryObserver(client, { queryKey, queryFn: async () => data });
    const stop = observer.subscribe(() => {});
    try {
      const matches = timeDependentQuery(1000, client);
      const cache = client.getQueryCache();
      expect(matches(cache.find({ queryKey })!)).toBe(false);
      expect(matches(cache.find({ queryKey: ['lists'] })!)).toBe(true);
    } finally {
      stop();
      client.clear();
    }
  });

  it('coalesces overlapping changes and leaves blurred observers dirty until focus', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const refresh = new QueryRefresh(client);
    const activeKey = ['reminders', { view: 'agenda' }];
    const hiddenKey = ['series-occurrences', 'series'];
    const readActive = vi.fn(async () => 'new active');
    const readHidden = vi.fn(async () => 'new history');
    client.setQueryData(activeKey, 'old active');
    client.setQueryData(hiddenKey, 'old history');
    const active = new QueryObserver(client, { queryKey: activeKey, queryFn: readActive });
    const hiddenOptions = { queryKey: hiddenKey, queryFn: readHidden };
    const hidden = new QueryObserver(client, { ...hiddenOptions, enabled: false });
    const stopActive = active.subscribe(() => {});
    const stopHidden = hidden.subscribe(() => {});
    try {
      refresh.request();
      refresh.request();
      await refresh.flush();
      expect(readActive).toHaveBeenCalledTimes(1);
      expect(readHidden).not.toHaveBeenCalled();
      expect(client.getQueryState(hiddenKey)?.isInvalidated).toBe(true);
      hidden.setOptions({ ...hiddenOptions, enabled: true });
      await vi.waitFor(() => expect(hidden.getCurrentResult().data).toBe('new history'));
      expect(readHidden).toHaveBeenCalledTimes(1);
    } finally {
      stopActive();
      stopHidden();
      client.clear();
    }
  });

  it('keeps a change that arrives during a read and never sends a duplicate concurrent read', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const refresh = new QueryRefresh(client);
    const queryKey = ['occurrence', 'item'];
    let completeOlder!: (value: string) => void;
    const read = vi
      .fn(async () => 'latest')
      .mockImplementationOnce(() => new Promise((resolve) => (completeOlder = resolve)));
    client.setQueryData(queryKey, 'cached');
    const observer = new QueryObserver(client, { queryKey, queryFn: read });
    const stop = observer.subscribe(() => {});
    try {
      refresh.request();
      const draining = refresh.flush();
      expect(read).toHaveBeenCalledTimes(1);
      refresh.request();
      refresh.request();
      expect(read).toHaveBeenCalledTimes(1);
      completeOlder('older');
      await draining;
      expect(read).toHaveBeenCalledTimes(2);
      expect(client.getQueryData(queryKey)).toBe('latest');
    } finally {
      stop();
      client.clear();
    }
  });

  it.each([
    [
      ['reminders', { view: 'agenda', search: 'A' }],
      ['reminders', { view: 'agenda', search: 'B' }],
    ],
    [
      ['occurrence', 'A'],
      ['occurrence', 'B'],
    ],
  ])('isolates a late retry for %j from the new scope', async (a, b) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    let finish!: (value: string) => void;
    const read = vi
      .fn(async () => 'fresh A')
      .mockRejectedValueOnce(new Error('initial'))
      .mockResolvedValueOnce('cached A')
      .mockRejectedValueOnce(new Error('refresh'))
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      );
    const observer = new QueryObserver(client, { queryKey: a, queryFn: read, enabled: false });
    const stop = observer.subscribe(() => {});
    try {
      const initial = await observer.refetch();
      expect(initial.isError).toBe(true);
      expect(initial.data).toBeUndefined();
      expect((await observer.refetch()).data).toBe('cached A');
      const retained = await observer.refetch();
      expect(retained.isRefetchError).toBe(true);
      expect(retained.data).toBe('cached A');
      const late = observer.refetch();
      observer.setOptions({ queryKey: b, queryFn: async () => 'active B' });
      await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe('active B'));
      finish('late A');
      await late;
      expect(observer.getCurrentResult().data).toBe('active B');
      expect(client.getQueryData(a)).toBe('late A');
    } finally {
      stop();
      client.clear();
    }
  });

  it.each(['editor-source', 'routine-editor-source'] as const)(
    'opens a fresh %s draft even while an older mount is refreshing the same item',
    async (scope) => {
      const client = new QueryClient();
      const first = editorSourceKey('first', scope, 'same');
      const second = editorSourceKey('second', scope, 'same');
      let finish!: (value: number) => void;
      try {
        client.setQueryData(first, 1);
        const late = client.fetchQuery({
          queryKey: first,
          queryFn: () =>
            new Promise<number>((resolve) => {
              finish = resolve;
            }),
        });
        expect(client.getQueryData(second)).toBeUndefined();
        await client.fetchQuery({ queryKey: second, queryFn: async () => 2 });
        finish(1);
        await late;
        expect(client.getQueryData(second)).toBe(2);
        expect(
          client.getQueryData(editorSourceKey('second', scope, undefined, 'same')),
        ).toBeUndefined();
      } finally {
        client.clear();
      }
    },
  );

  it('defers background refresh and rereads projections only at their reported clock boundary', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const refresh = new QueryRefresh(client);
    const queryKey = ['reminders', { view: 'today' }];
    const data = { pages: [{ nextProjectionChangeAtMs: 1000 }] };
    const read = vi.fn(async () => data);
    client.setQueryData(queryKey, data);
    const observer = new QueryObserver(client, { queryKey, queryFn: read });
    const stop = observer.subscribe(() => {});
    try {
      refresh.request(timeDependentQuery(999));
      await refresh.flush();
      expect(read).not.toHaveBeenCalled();
      refresh.setForeground(false);
      refresh.request(timeDependentQuery(1000));
      await refresh.flush();
      expect(read).not.toHaveBeenCalled();
      expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
      refresh.setForeground(true);
      await refresh.flush();
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      client.clear();
    }
  });
});
