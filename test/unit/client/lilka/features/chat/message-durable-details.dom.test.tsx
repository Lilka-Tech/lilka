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
  Node: browser.Node,
  Element: browser.Element,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const rpc = createTRPCReact<any>();
const calls: any[] = [];
const secret = 'synthetic-fixture-secret';
const client = createTRPCClient<any>({
  links: [
    () =>
      ({ op }) =>
        observable((observer) => {
          calls.push(op);
          const input = op.input as any;
          const data = op.path.endsWith('Detail')
            ? {
                id: 'message-fixture',
                role: 'assistant',
                content: `**Answer** ${secret}`,
                input: JSON.stringify({ token: secret }),
                createdAt: new Date().toISOString(),
              }
            : input.offset
              ? { field: input.field, offset: 18, nextOffset: null, totalCharacters: 36, text: 'RAW_PRIVATE_PART_B', offsetUnit: 'unicode-code-points' }
              : { field: input.field, offset: 0, nextOffset: 18, totalCharacters: 36, text: 'RAW_PRIVATE_PART_A', offsetUnit: 'unicode-code-points' };
          observer.next({ result: { data } });
          observer.complete();
          return () => {};
        }),
  ],
});
mock.module('@/client/lilka/service', () => ({ trpc: rpc, trpcClient: client, apiTrpc: rpc, apiTrpcClient: client }));
const { MessageDurableDetails } = await import('@/client/lilka/features/chat/components/MessagesList/MessageDurableDetails');
const { residentPayloadBudget } = await import('@/client/lilka/hooks/resident-payload-budget');
const pause = () => new Promise((resolve) => setTimeout(resolve, 15));
test('SC13/SC17/SC38 real Query detail stays lazy, redacts complete small document and requires explicit raw reveal; ranges replace and close releases all owners', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement('div');
  const root = createRoot(host);
  const id = '00000000-0000-4000-8000-000000000001';
  expect(residentPayloadBudget.acquire('fixture-main-chat', id, 6 * 1024 * 1024)).toBe(true);
  const tree = createElement(
    QueryClientProvider,
    { client: queryClient },
    createElement(
      rpc.Provider,
      { client, queryClient },
      createElement(MessageDurableDetails, { conversationId: id as any, messageId: '00000000-0000-4000-8000-000000000002' as any, originalBytes: 1000 }),
    ),
  );
  try {
    await act(async () => {
      root.render(tree);
      await pause();
    });
    expect(calls).toHaveLength(0);
    const details = host.querySelector('details')!;
    await act(() => {
      details.open = true;
      details.dispatchEvent(new browser.Event('toggle'));
    });
    await act(pause);
    await act(pause);
    expect(calls.map((call) => call.path)).toEqual(['messageRouter.queryConversationMessageDetail']);
    expect(host.textContent).toContain('Answer');
    expect(host.textContent).toContain('[REDACTED]');
    expect(host.textContent).not.toContain(secret);
    expect(host.querySelector('strong')?.textContent).toBe('Answer');
    await act(() => {
      (host.querySelector('[data-durable-reveal]') as HTMLButtonElement).click();
    });
    await act(pause);
    await act(pause);
    expect(host.textContent).toContain('RAW_PRIVATE_PART_A');
    expect(calls.filter((call) => call.path.endsWith('ContentRange'))).toHaveLength(1);
    await act(() => {
      (host.querySelector('[data-durable-range-next]') as HTMLButtonElement).click();
    });
    await act(pause);
    await act(pause);
    expect(host.textContent).toContain('RAW_PRIVATE_PART_B');
    expect(host.textContent).not.toContain('RAW_PRIVATE_PART_A');
    await act(() => {
      details.open = false;
      details.dispatchEvent(new browser.Event('toggle'));
    });
    await act(pause);
    expect(host.textContent).not.toContain('RAW_PRIVATE_PART_B');
    expect(residentPayloadBudget.inspect().reservedBytes).toBe(6 * 1024 * 1024);
  } finally {
    await act(async () => {
      root.unmount();
      await pause();
    });
    queryClient.clear();
    residentPayloadBudget.release('fixture-main-chat');
  }
  expect(residentPayloadBudget.inspect().owners).toBe(0);
});
