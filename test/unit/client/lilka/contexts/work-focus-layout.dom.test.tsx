import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('restores panel preferences after focus and keeps the preferred width across viewport changes and remounts', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceChromeProvider, useWorkspaceChrome } = await import('@/client/lilka/contexts/WorkspaceChromeContext');
  const { ResizableWorkSidePanel } = await import('@/client/lilka/features/projects/views/ResizableWorkSidePanel');
  let chrome: ReturnType<typeof useWorkspaceChrome>;
  function Surface() {
    chrome = useWorkspaceChrome();
    return (
      <ResizableWorkSidePanel storageKey="qa:panel" resizeAriaLabel="Resize">
        Content
      </ResizableWorkSidePanel>
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  localStorage.setItem('qa:panel', '850');
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  try {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <Surface />
        </WorkspaceChromeProvider>,
      ),
    );
    const initial = { hidden: chrome!.codeSidebarHidden, tab: chrome!.codeSidebarTab, chat: chrome!.chatSidebarHidden };
    await act(async () => chrome!.setWorkConversationFocus(true));
    expect(localStorage.getItem('lilka:work:conversationFocus')).toBe('true');
    expect({ hidden: chrome!.codeSidebarHidden, tab: chrome!.codeSidebarTab, chat: chrome!.chatSidebarHidden }).toEqual(initial);
    await act(async () => {
      Object.defineProperty(window, 'innerWidth', { value: 900 });
      window.dispatchEvent(new window.Event('resize'));
    });
    expect(localStorage.getItem('qa:panel')).toBe('850');
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <Surface />
        </WorkspaceChromeProvider>,
      ),
    );
    expect(chrome!.workConversationFocus).toBe(true);
    expect(localStorage.getItem('qa:panel')).toBe('850');
    await act(async () => {
      Object.defineProperty(window, 'innerWidth', { value: 1600 });
      window.dispatchEvent(new window.Event('resize'));
      chrome!.setWorkConversationFocus(false);
    });
    expect(container.querySelector('[role="separator"]')?.getAttribute('aria-valuenow')).toBe('850');
    expect({ hidden: chrome!.codeSidebarHidden, tab: chrome!.codeSidebarTab, chat: chrome!.chatSidebarHidden }).toEqual(initial);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
