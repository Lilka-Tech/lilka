import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('uses icon-only sibling actions and preserves worktree picker, validation, Escape and focus', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    HTMLSelectElement: browser.HTMLSelectElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { NewConversationButton } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let normalCalls = 0;
  let worktreeCalls = 0;
  const render = async (disabled = false, supported = true) =>
    act(async () =>
      root.render(
        <NewConversationButton
          onCurrent={() => normalCalls++}
          onWorktree={supported ? () => worktreeCalls++ : undefined}
          worktreeBasePicker={
            supported ? (
              <select aria-label="Base branch">
                <option>main</option>
              </select>
            ) : undefined
          }
          worktreeCreationDisabled={disabled}
          worktreeCreationDisabledReason="Invalid branch"
        />,
      ),
    );
  const trigger = () => container.querySelector<HTMLButtonElement>('[aria-label="New chat in worktree"]')!;
  const current = () => container.querySelector<HTMLButtonElement>('[aria-label="New chat in current workspace"]')!;
  const settleFocus = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  try {
    await render();
    expect(container.querySelectorAll('.lk-new-chat-control button')).toHaveLength(2);
    expect(trigger().textContent).toBe('');
    expect(current().textContent).toBe('');
    expect(trigger().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(current().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    await act(async () => current().click());
    expect(normalCalls).toBe(1);
    expect(worktreeCalls).toBe(0);
    await act(async () => trigger().focus());
    expect(normalCalls).toBe(1);
    expect(worktreeCalls).toBe(0);
    await act(async () => trigger().click());
    await settleFocus();
    expect(container.querySelector('[data-picker-open="true"]')).not.toBeNull();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Base branch');
    await act(async () => dialog.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settleFocus();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await render(true);
    await act(async () => trigger().click());
    const create = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Create in worktree')!;
    expect(create.disabled).toBe(true);
    await act(async () => create.click());
    expect(worktreeCalls).toBe(0);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Invalid branch');
    await render(false);
    await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Create in worktree')!.click());
    expect(worktreeCalls).toBe(1);
    expect(normalCalls).toBe(1);
    await render(false, false);
    expect(container.querySelectorAll('.lk-new-chat-control button')).toHaveLength(1);
    expect(container.querySelector('.lk-new-chat-control__worktree')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
