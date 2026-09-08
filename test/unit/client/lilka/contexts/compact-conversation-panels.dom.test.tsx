import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('offers compact panels explicitly and preserves the saved desktop layout across zoom changes', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const listeners = new Set<() => void>();
  const media = {
    matches: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  window.matchMedia = (() => media) as never;
  const { createRoot } = await import('react-dom/client');
  const { useCompactConversationPanels } = await import('@/client/lilka/features/projects/hooks/useCompactConversationPanels');
  const { WorkspaceChromeProvider, useWorkspaceChrome } = await import('@/client/lilka/contexts/WorkspaceChromeContext');
  let panels: ReturnType<typeof useCompactConversationPanels>;
  let chrome: ReturnType<typeof useWorkspaceChrome>;
  function Surface() {
    panels = useCompactConversationPanels();
    chrome = useWorkspaceChrome();
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <Surface />
        </WorkspaceChromeProvider>,
      ),
    );
    await act(async () => chrome!.setSidebarWidth('scout', 350));
    const before = { ...localStorage };
    await act(async () => {
      media.matches = true;
      listeners.forEach((listener) => {
        listener();
      });
    });
    expect(panels!.compact).toBe(true);
    expect(panels!.panelsVisible).toBe(false);
    await act(async () => panels!.togglePanels());
    expect(panels!.panelsVisible).toBe(true);
    await act(async () => {
      media.matches = false;
      listeners.forEach((listener) => {
        listener();
      });
    });
    expect(panels!.compact).toBe(false);
    expect(chrome!.workConversationFocus).toBe(false);
    expect(chrome!.sidebarWidths.scout).toBe(350);
    expect({ ...localStorage }).toEqual(before);
    await act(async () => {
      media.matches = true;
      listeners.forEach((listener) => {
        listener();
      });
    });
    expect(panels!.panelsVisible).toBe(false);
  } finally {
    await act(async () => root.unmount());
    expect(listeners.size).toBe(0);
    window.happyDOM.abort();
  }
});
