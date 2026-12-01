import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import { observable } from '@trpc/server/observable';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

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
const rpc = createTRPCReact<any>(),
  calls: any[] = [];
let mode = 'valid';
let pendingCancelled = 0;
const conversationId = '10000000-0000-4000-8000-000000000001',
  runId = '20000000-0000-4000-8000-000000000001';
const page = (input: any) => ({
  conversationId: mode === 'foreign' ? 'FOREIGN_CONVERSATION' : conversationId,
  runId,
  text: mode === 'oversize' ? 'x'.repeat(65537) : input.offset ? 'ORIGINAL_PAGE_B' : 'ORIGINAL_PAGE_A',
  offset: input.offset ?? 0,
  nextOffset: input.offset ? null : 15,
  totalCharacters: 30,
  totalBytes: 30,
  sourceVersion: 'version-1',
  status: 'waiting_input',
  encoding: 'utf8',
});
const client = createTRPCClient<any>({
  links: [
    () =>
      ({ op }) =>
        observable((observer) => {
          calls.push(op);
          if (mode === 'pending' && op.path.endsWith('queryConversationClosedExecutionDetails')) {
            op.signal?.addEventListener(
              'abort',
              () => {
                pendingCancelled++;
                observer.error(new Error('fixture aborted'));
              },
              { once: true },
            );
            return () => {};
          }
          const data = op.path.endsWith('queryLatestConversationGeneration')
            ? {
                runId,
                executorKind: 'closed',
                status: 'waiting_input',
                waitingInput: {
                  requestId: 'request-1',
                  version: 1,
                  fields: ['answer'],
                  schema: { properties: { answer: { type: 'string', title: 'Required answer' } } },
                },
              }
            : page(op.input);
          observer.next({ result: { data } });
          observer.complete();
          return () => {};
        }),
  ],
});
mock.module('@/client/lilka/service', () => ({ trpc: rpc, trpcClient: client, apiTrpc: rpc, apiTrpcClient: client }));
const { ClosedExecutionDetails, validateClosedDetailsPage } = await import('@/client/lilka/features/chat/components/ClosedExecutionDetails');
const { ClosedRunInput } = await import('@/client/lilka/features/chat/components/ClosedRunInput');
const { residentPayloadBudget } = await import('@/client/lilka/hooks/resident-payload-budget');
const pause = () => new Promise((resolve) => setTimeout(resolve, 15));
async function mount(element: any) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    host = document.createElement('div'),
    root = createRoot(host);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(rpc.Provider, { client, queryClient }, element)));
    await pause();
  });
  return {
    host,
    queryClient,
    async close() {
      await act(async () => {
        root.unmount();
        await pause();
      });
      queryClient.clear();
    },
  };
}
async function reveal(host: HTMLElement) {
  await act(() => {
    const details = host.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new browser.Event('toggle'));
  });
  await act(() => {
    (host.querySelector('[data-durable-reveal]') as HTMLButtonElement).click();
  });
  await act(pause);
  await act(pause);
}
test('closed original detail SSR/real Query is explicit, paged and releases cache/lease on close', async () => {
  calls.length = 0;
  mode = 'valid';
  expect(renderToStaticMarkup(createElement(ClosedExecutionDetails, { conversationId, runId }))).not.toContain('ORIGINAL');
  expect(calls).toHaveLength(0);
  const f = await mount(createElement(ClosedExecutionDetails, { conversationId, runId }));
  try {
    expect(calls).toHaveLength(0);
    await reveal(f.host);
    expect(f.host.textContent).toContain('ORIGINAL_PAGE_A');
    expect(residentPayloadBudget.inspect().reservedBytes).toBe(512 * 1024);
    const buttons = [...f.host.querySelectorAll('[data-closed-details-page] button')];
    await act(() => {
      (buttons.at(-1) as HTMLButtonElement).click();
    });
    await act(pause);
    await act(pause);
    expect(f.host.textContent).toContain('ORIGINAL_PAGE_B');
    expect(f.host.textContent).not.toContain('ORIGINAL_PAGE_A');
    expect(calls.at(-1).input).toMatchObject({ offset: 15, sourceVersion: 'version-1' });
    await act(() => {
      const details = f.host.querySelector('details')!;
      details.open = false;
      details.dispatchEvent(new browser.Event('toggle'));
    });
    await act(pause);
    expect(residentPayloadBudget.inspect().owners).toBe(0);
    expect(f.host.querySelector('pre')).toBeNull();
    expect(f.queryClient.getQueryCache().getAll()).toHaveLength(0);
  } finally {
    await f.close();
  }
});
for (const rejected of ['foreign', 'oversize'])
  test(`closed details refuse ${rejected} response before original text rendering`, async () => {
    mode = rejected;
    const f = await mount(createElement(ClosedExecutionDetails, { conversationId, runId }));
    try {
      await reveal(f.host);
      expect(f.host.querySelector('pre')).toBeNull();
      expect(f.host.querySelector('[role=alert]')?.textContent).toContain(rejected === 'foreign' ? 'FOREIGN_RESPONSE' : 'OVERSIZE');
    } finally {
      await f.close();
    }
    expect(residentPayloadBudget.inspect().owners).toBe(0);
  });
test('closed waiting request form remains actionable alongside explicit details and source fence rejects mixed pages', async () => {
  mode = 'valid';
  const f = await mount(createElement(ClosedRunInput, { conversationId }));
  await act(pause);
  await act(pause);
  try {
    expect(f.host.querySelector('form')).not.toBeNull();
    expect(f.host.querySelector('input')).not.toBeNull();
    await reveal(f.host);
    expect(f.host.querySelector('form input')).not.toBeNull();
    expect(f.host.querySelector('form button[type=submit]')).not.toBeNull();
    expect(() => validateClosedDetailsPage(page({ offset: 15 }), { conversationId, runId, offset: 15, sourceVersion: 'other-version' })).toThrow(
      'SOURCE_CHANGED',
    );
  } finally {
    await f.close();
  }
});

test('closing explicit details cancels its pending RPC and releases the resident lease', async () => {
  mode = 'pending';
  pendingCancelled = 0;
  const f = await mount(createElement(ClosedExecutionDetails, { conversationId, runId }));
  try {
    await reveal(f.host);
    expect(residentPayloadBudget.inspect().reservedBytes).toBe(512 * 1024);
    await act(() => {
      const details = f.host.querySelector('details')!;
      details.open = false;
      details.dispatchEvent(new browser.Event('toggle'));
    });
    await act(pause);
    expect(pendingCancelled).toBe(1);
    expect(residentPayloadBudget.inspect().owners).toBe(0);
    expect(f.queryClient.getQueryCache().getAll()).toHaveLength(0);
  } finally {
    await f.close();
  }
});
