import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ children }: any) => <aside>{children}</aside> }));

it('highlights the menu inside the whole row and tracks background execution independently of selection', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const selected: string[] = [];
  const conversations: any[] = ['a', 'b'].map((id) => ({
    id,
    title: `Conversa ${id}`,
    kind: 'agent',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));
  const render = (running: string[]) =>
    act(async () =>
      root.render(
        <ChatSidebar
          conversations={conversations}
          activeId="a"
          generatingConversationIds={new Set(running)}
          targetIdentity={new Map()}
          onSelect={(id) => selected.push(id)}
          onConversationAction={() => {}}
        />,
      ),
    );
  try {
    await render(['b']);
    const rows = [...container.querySelectorAll('.lk-conversation-row')];
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('data-selected')).toBe('true');
    expect(rows[0].getAttribute('data-running')).toBe('false');
    expect(rows[1].getAttribute('data-selected')).toBe('false');
    expect(rows[1].getAttribute('data-running')).toBe('true');
    expect(rows[0].querySelectorAll('button').length).toBeGreaterThan(1);
    const menu = rows[0].querySelectorAll('button')[1];
    await act(async () => (menu as HTMLButtonElement).click());
    expect(selected).toEqual([]);
    await render([]);
    expect(container.querySelectorAll('[data-running="true"]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
