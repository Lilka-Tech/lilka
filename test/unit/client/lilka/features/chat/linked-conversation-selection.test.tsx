import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { resolveLinkedConversation, shouldWaitForLinkedConversation } from '@/client/lilka/features/chat/resolve-linked-conversation';

const child = { id: 'child', projectId: 'project', kind: 'agent', surface: 'chat', parentConversationId: 'parent', title: 'Child conversation' };
it('resolves side chats and subagents excluded from the root index and rejects stale or foreign results', () => {
  expect(resolveLinkedConversation('child', 'project', child)).toBe(child);
  expect(resolveLinkedConversation('child', 'other-project', child)).toBeNull();
  expect(resolveLinkedConversation('next-child', 'project', child)).toBeNull();
  expect(resolveLinkedConversation('child', 'project', { ...child, kind: 'agency' })).toBeNull();
  expect(resolveLinkedConversation('child', 'project', { ...child, surface: 'code' })).toBeNull();
  expect(resolveLinkedConversation('child', 'project', undefined)).toBeNull();
});
it('waits through route synchronization and lookup, and permits fallback after missing or failed lookup', () => {
  const state = { activeId: 'child', routeId: 'child', enabled: true, pending: false, fetching: false };
  expect(shouldWaitForLinkedConversation({ ...state, activeId: 'parent' })).toBe(true);
  expect(shouldWaitForLinkedConversation({ ...state, pending: true })).toBe(true);
  expect(shouldWaitForLinkedConversation({ ...state, fetching: true })).toBe(true);
  expect(shouldWaitForLinkedConversation(state)).toBe(false);
  expect(shouldWaitForLinkedConversation({ ...state, enabled: false, pending: true })).toBe(false);
});
it('keeps the selected child while lookup is pending, renders it when loaded, and leaves the sidebar unchanged', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  const roots = [{ ...child, id: 'parent', title: 'Root conversation' }];
  function Selection({ loading, data }: { loading: boolean; data?: typeof child }) {
    const selected = resolveLinkedConversation('child', 'project', data);
    const waiting = shouldWaitForLinkedConversation({ activeId: 'child', routeId: 'child', enabled: true, pending: loading, fetching: loading });
    return (
      <>
        <nav>
          {roots.map((item) => (
            <span key={item.id}>{item.title}</span>
          ))}
        </nav>
        <main>{selected?.title ?? (waiting ? 'Loading child' : 'Fallback')}</main>
      </>
    );
  }
  try {
    await act(async () => root.render(<Selection loading />));
    expect(container.querySelector('main')?.textContent).toBe('Loading child');
    await act(async () => root.render(<Selection loading={false} data={JSON.parse(JSON.stringify(child))} />));
    expect(container.querySelector('main')?.textContent).toBe('Child conversation');
    expect(container.querySelector('nav')?.textContent).toBe('Root conversation');
    await act(async () => root.render(<Selection loading={false} />));
    expect(container.querySelector('main')?.textContent).toBe('Fallback');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
