import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const updates: unknown[] = [];
let invalidations = 0;
const trpcClientStub: any = new Proxy(() => Promise.resolve({ items: [], nextCursor: null }), {
  get: () => trpcClientStub,
  apply: () => Promise.resolve({ items: [], nextCursor: null }),
});
mock.module('@/client/lilka/service', () => ({
  trpcClient: trpcClientStub,
  trpc: {
    useUtils: () => ({
      conversationRouter: {
        invalidate: async () => {
          invalidations++;
        },
      },
    }),
    conversationRouter: {
      updateConversation: {
        useMutation: (options: any) => ({
          isPending: false,
          error: null,
          mutate: (data: unknown) => {
            updates.push(data);
            options.onSuccess();
          },
        }),
      },
    },
  },
}));
it('recovers a failed auxiliary title using only the existing rename mutation', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AuxiliaryTitleRecovery, isAuxiliaryTitleFailure } = await import('@/client/lilka/features/conversation-debugger/ConversationActivity');
  expect(isAuxiliaryTitleFailure({ type: 'hook.action.failed', payload: { metadata: { auxiliaryKind: 'conversation-title' } } })).toBe(true);
  expect(isAuxiliaryTitleFailure({ type: 'hook.action.failed', payload: { metadata: { auxiliaryKind: 'critical' } } })).toBe(false);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AuxiliaryTitleRecovery conversationId="conversation-A" />));
    expect(container.textContent).toContain('The answer completed');
    await act(async () => container.querySelector('button')!.click());
    const input = document.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'Recovered title');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await act(async () => document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    expect(updates).toEqual([{ id: 'conversation-A', title: 'Recovered title' }]);
    expect(invalidations).toBe(1);
    expect(container.textContent).toContain('Title saved');
    expect(document.querySelector<HTMLDialogElement>('[role="dialog"]')?.open ?? false).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
