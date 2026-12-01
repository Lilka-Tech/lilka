import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserTabWebview', () => ({
  WorkBrowserTabWebview: ({
    tabId,
    onWebviewReady,
    onGuestDomReady,
  }: {
    tabId: string;
    onWebviewReady: (tabId: string, node: unknown) => void;
    onGuestDomReady: (tabId: string) => void;
  }) => (
    <div data-testid="work-browser-webview">
      <button
        type="button"
        data-testid="attach-guest"
        onClick={() =>
          onWebviewReady(tabId, {
            getWebContentsId: () => {
              throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted');
            },
          })
        }
      >
        Attach
      </button>
      <button
        type="button"
        data-testid="ready-guest"
        onClick={() => {
          onWebviewReady(tabId, { getWebContentsId: () => 42 });
          onGuestDomReady(tabId);
        }}
      >
        Ready
      </button>
    </div>
  ),
}));
mock.module('@/client/lilka/features/projects/views/WorkPanelTabBarPortal', () => ({
  useWorkPanelTabBarDock: () => ({ docked: false }),
  WorkPanelTabBarPortal: ({ children }: { children: React.ReactNode }) => <div role="toolbar">{children}</div>,
}));
mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserToolbar', () => ({
  WorkBrowserToolbar: () => <div role="toolbar" aria-label="Browser tools" />,
}));

describe('WorkBrowserPanel (DOM visual smoke)', () => {
  let window: Window;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window = new Window();
    (globalThis as typeof globalThis & { window: Window; document: Document }).window = window;
    (globalThis as typeof globalThis & { document: Document }).document = window.document;
    container = window.document.createElement('div');
    window.document.body.appendChild(container);
    root = createRoot(container);
    window.localStorage.clear();
    (window as unknown as { electronAPI?: Record<string, unknown> }).electronAPI = {
      ensureWorkBrowserProfile: async () => ({ migrated: false }),
      registerWorkBrowserTab: async () => ({ ok: true }),
      updateWorkBrowserTab: async () => ({ ok: true }),
      unregisterWorkBrowserTab: async () => ({ ok: true }),
      onWorkBrowserAgentActivity: () => () => {},
      onWorkBrowserAgentOpenTab: () => () => {},
      onWorkBrowserAgentFocusTab: () => () => {},
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    window.close();
  });

  it('renders browser chrome with a new-tab control when visible', async () => {
    const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
    await act(async () => {
      root.render(<WorkBrowserPanel projectId="project-smoke" visible />);
    });
    const section = container.querySelector('[data-work-surface="browser"]');
    expect(section).toBeTruthy();
    expect(container.querySelector('[aria-label="Browser tools"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="New browser tab"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="work-browser-webview"]')).toBeTruthy();
  });

  it('waits for dom-ready before reading guest APIs and registering the tab', async () => {
    const register = mock(async (_payload: unknown) => ({ ok: true }));
    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI.registerWorkBrowserTab = register;
    const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
    await act(async () => root.render(<WorkBrowserPanel projectId="project-ready" visible />));
    await act(async () => (container.querySelector('[data-testid="attach-guest"]') as HTMLElement).click());
    expect(register).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('[role="tab"]') as HTMLElement).click());
    expect(register).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('[data-testid="ready-guest"]') as HTMLElement).click());
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0]?.[0]).toMatchObject({
      projectId: 'project-ready',
      webContentsId: 42,
    });
  });
});
