import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import { observable } from '@trpc/server/observable';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const browser = new Window({ url: 'http://127.0.0.1/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const rpc = createTRPCReact<any>();
const calls: any[] = [];
const rows = Array.from({ length: 10000 }, (_, n) => ({
  id: String(n).padStart(6, '0'),
  role: 'assistant',
  content: n === 17 ? 'needle-only-17' : `message-${n}`,
  createdAt: '2026-10-21T00:00:00.000Z',
}));
const client = createTRPCClient<any>({
  links: [
    () =>
      ({ op }) =>
        observable((observer) => {
          calls.push(op);
          const input = op.input as any;
          const filtered = rows.filter((row) => (!input.before || row.id < input.before.id) && (!input.search || row.content.includes(input.search)));
          const selected = filtered.slice(-100);
          observer.next({
            result: { data: { messages: selected, nextCursor: filtered.length > 100 ? { id: selected[0].id, createdAt: selected[0].createdAt } : null } },
          });
          observer.complete();
          return () => {};
        }),
  ],
});
mock.module('@/client/lilka/service', () => ({ trpc: rpc }));
const { useConversationHistoryWindow } = await import('@/client/lilka/hooks/useConversationHistoryWindow');
const { residentPayloadBudget } = await import('@/client/lilka/hooks/resident-payload-budget');
const pause = () => new Promise((resolve) => setTimeout(resolve, 15));
test('SC13/SC20/SC21 actual React Query hook pages 10k rows without concatenation, searches all history, restores cursor and releases hidden cache', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement('div');
  const root = createRoot(host);
  let api: ReturnType<typeof useConversationHistoryWindow>;
  function Probe({ enabled }: { enabled: boolean }) {
    api = useConversationHistoryWindow('00000000-0000-4000-8000-000000000001', enabled, 0);
    return createElement('output', null, api.messages.map((row) => row.id).join(','));
  }
  const tree = (enabled: boolean) =>
    createElement(QueryClientProvider, { client: queryClient }, createElement(rpc.Provider, { client, queryClient }, createElement(Probe, { enabled })));
  try {
    await act(async () => {
      root.render(tree(true));
      await pause();
    });
    await act(pause);
    expect(api!.messages).toHaveLength(100);
    expect(api!.messages[0].id).toBe('009900');
    expect(calls).toHaveLength(1);
    await act(async () => {
      api!.navigation.older?.();
      await pause();
    });
    await act(pause);
    expect(api!.messages).toHaveLength(100);
    expect(api!.messages[0].id).toBe('009800');
    await act(async () => {
      root.render(tree(false));
      await pause();
    });
    await act(pause);
    expect(api!.messages).toHaveLength(0);
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.data !== undefined),
    ).toHaveLength(0);
    await act(async () => {
      root.render(tree(true));
      await pause();
    });
    await act(pause);
    expect(api!.messages[0].id).toBe('009800');
    await act(() => {
      api!.navigation.setSearch('needle-only-17');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 280));
    });
    await act(pause);
    expect(api!.messages.map((row) => row.id)).toEqual(['000017']);
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.data !== undefined),
    ).toHaveLength(1);
  } finally {
    await act(async () => {
      root.unmount();
      await pause();
    });
    queryClient.clear();
  }
  expect(residentPayloadBudget.inspect().owners).toBe(0);
});
