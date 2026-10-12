import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ children }: any) => <aside>{children}</aside> }));
it('shows workspace choices before interaction and restores focus and branch draft after Escape', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    HTMLSelectElement: window.HTMLSelectElement,
    Node: window.Node,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');
  let current = 0,
    worktree = 0;
  function App() {
    const [branch, setBranch] = useState('main');
    return (
      <ChatSidebar
        conversations={[]}
        activeId={null}
        onSelect={() => {}}
        targetIdentity={new Map()}
        onNewConversation={() => current++}
        onNewConversationInWorktree={() => worktree++}
        worktreeBasePicker={
          <>
            <input aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
            <select aria-label="Base">
              <option>main</option>
            </select>
          </>
        }
      />
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  try {
    await act(async () => root.render(<App />));
    const currentButton = container.querySelector('button[aria-label="New thread"]') as HTMLButtonElement;
    const trigger = container.querySelector('button[aria-label="New chat in worktree"]') as HTMLButtonElement;
    expect(currentButton).not.toBeNull();
    expect(trigger).not.toBeNull();
    expect(currentButton.closest('.lk-chat-sidebar-footer')).toBe(
      container.querySelector('input[aria-label="Search threads by title or agent"]')?.closest('.lk-chat-sidebar-footer'),
    );
    await act(async () => currentButton.click());
    expect(current).toBe(1);
    expect(worktree).toBe(0);
    await act(async () => trigger.click());
    await settle();
    const field = document.querySelector('input[aria-label="Branch"]') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(field, 'feature/qa');
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(worktree).toBe(0);
    await act(async () => trigger.click());
    await settle();
    expect((document.querySelector('input[aria-label="Branch"]') as HTMLInputElement).value).toBe('feature/qa');
    const select = document.querySelector('select[aria-label="Base"]') as HTMLSelectElement;
    select.focus();
    await act(async () => select.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true })));
    await act(async () => select.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => select.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await act(async () => trigger.click());
    await settle();
    const create = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Create in worktree')!;
    await act(async () => create.click());
    expect(worktree).toBe(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
