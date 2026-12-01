import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let result: any = { status: 'no_op', strategy: null, checkpoint: null };
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ conversationRouter: { queryConversationById: { invalidate: async () => {} } } }),
    userSettingsRouter: { queryUserSettings: { useQuery: () => ({ data: {} }) }, updateUserSettings: { useMutation: () => ({}) } },
    messageRouter: { compactConversationContextNow: { useMutation: () => ({ isSuccess: true, data: result }) } },
  },
}));
const { ContextWindowControl } = await import('@/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl');
let cleanup = () => {};
afterEach(() => cleanup());
async function view() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  cleanup = () => {
    act(() => root.unmount());
    browser.close();
  };
  await act(async () => root.render(<ContextWindowControl conversationId="qa-conversation" />));
  await act(async () => container.querySelector('button')?.click());
  return container;
}
it('explains an ineligible no-op instead of silently returning', async () => {
  result = { status: 'no_op', strategy: null, checkpoint: null };
  const container = await view();
  expect(container.querySelector('[role="status"]')?.textContent).toContain('latest turn');
});
it('reports fallback and growing estimates without claiming savings', async () => {
  result = { status: 'completed', strategy: 'fallback', checkpoint: { tokensBefore: 50, tokensAfter: 90 } };
  const container = await view();
  const feedback = container.querySelector('[role="status"]')?.textContent ?? '';
  expect(feedback).toContain('fallback');
  expect(feedback).toContain('50 → 90');
  expect(feedback).not.toContain('saved');
});
