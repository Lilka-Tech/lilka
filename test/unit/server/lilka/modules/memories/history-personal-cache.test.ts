import { expect, it } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { historyPersonalCacheHash } from '@/client/lilka/features/memories/historyPersonalCache';

for (const route of ['storageUsage', 'overview', 'readSource', 'executionJournal', 'deletion-list'])
  it(`partitions ${route} and its late response by account`, async () => {
    const client = new QueryClient();
    const key = [
      [route === 'deletion-list' ? 'historyDeletionRouter' : 'historyRouter', route === 'deletion-list' ? 'list' : route],
      { input: {}, type: 'query' },
    ];
    const a = historyPersonalCacheHash({ sub: 'a', email: 'same@example.test' });
    const b = historyPersonalCacheHash({ sub: 'b', email: 'same@example.test' });
    let finish!: (value: number) => void;
    try {
      const pending = client.fetchQuery({
        queryKey: key,
        queryKeyHashFn: a,
        queryFn: () =>
          new Promise<number>((resolve) => {
            finish = resolve;
          }),
      });
      expect(await client.fetchQuery({ queryKey: key, queryKeyHashFn: b, queryFn: async () => 2 })).toBe(2);
      finish(1);
      await pending;
      expect(client.getQueryCache().get(a(key))?.state.data).toBe(1);
      expect(client.getQueryCache().get(b(key))?.state.data).toBe(2);
      expect(a(key)).not.toBe(historyPersonalCacheHash(null)(key));
      expect(a(key)).not.toBe(historyPersonalCacheHash({ email: 'same@example.test' })(key));
    } finally {
      client.clear();
    }
  });

it('switches an active observer without retaining another account result', async () => {
  const client = new QueryClient();
  const key = [['historyRouter', 'overview'], { input: {}, type: 'query' }];
  const a = historyPersonalCacheHash({ sub: 'a', email: 'a@example.test' });
  const b = historyPersonalCacheHash({ sub: 'b', email: 'b@example.test' });
  let finishB!: (value: string) => void;
  const observer = new QueryObserver(client, { queryKey: key, queryKeyHashFn: a, queryFn: async () => 'private A', staleTime: 0, gcTime: 0 });
  const unsubscribe = observer.subscribe(() => {});
  try {
    await observer.refetch();
    expect(observer.getCurrentResult().data).toBe('private A');
    observer.setOptions({
      queryKey: key,
      queryKeyHashFn: b,
      queryFn: () =>
        new Promise<string>((resolve) => {
          finishB = resolve;
        }),
      staleTime: 0,
      gcTime: 0,
    });
    expect(observer.getCurrentResult().data).toBeUndefined();
    expect(observer.getCurrentResult().isPending).toBe(true);
    finishB('private B');
    await observer.refetch();
    expect(observer.getCurrentResult().data).toBe('private B');
  } finally {
    unsubscribe();
    observer.destroy();
    client.clear();
  }
});
