import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ children }: { children: unknown }) => <aside>{children}</aside> }));

it('renders a single new-thread action without the legacy worktree split picker', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');
  let current = 0;

  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ChatSidebar
          conversations={[]}
          activeId={null}
          onSelect={() => {}}
          targetIdentity={new Map()}
          onNewConversation={() => {
            current += 1;
          }}
        />,
      ),
    );
    const currentButton = container.querySelector('button[aria-label="New thread"]') as HTMLButtonElement;
    const worktreeTrigger = container.querySelector('button[aria-label="New chat in worktree"]');
    expect(currentButton).not.toBeNull();
    expect(worktreeTrigger).toBeNull();
    expect(currentButton.closest('.lk-chat-sidebar-footer')).toBe(
      container.querySelector('input[aria-label="Search threads by title or agent"]')?.closest('.lk-chat-sidebar-footer'),
    );
    await act(async () => currentButton.click());
    expect(current).toBe(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
