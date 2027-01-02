import { describe, expect, it, mock } from 'bun:test';
import { act, renderWithProviders, useClientDom } from '../../../../../../harnesses/client-dom.harness';

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('WorkBrowserPanel DOM & guest lifecycle', () => {
  const dom = useClientDom({ url: 'http://127.0.0.1/' });

  function installElectronApi(overrides: Record<string, unknown> = {}) {
    const win = dom.getHandle().window as unknown as { electronAPI?: Record<string, unknown> };
    const api: Record<string, unknown> = {
      ensureWorkBrowserProfile: async () => ({ migrated: false }),
      registerWorkBrowserTab: async () => ({ ok: true }),
      updateWorkBrowserTab: async () => ({ ok: true }),
      unregisterWorkBrowserTab: async () => ({ ok: true }),
      onWorkBrowserGuestProtection: () => () => {},
      getWorkBrowserGuestProtection: async (id: number) => ({ webContentsId: id, revision: 1, ready: true, dirty: false, audible: false, downloads: 0 }),
      onWorkBrowserAgentActivity: () => () => {},
      onWorkBrowserAgentOpenTab: () => () => {},
      onWorkBrowserAgentFocusTab: () => () => {},
      ...overrides,
    };
    win.electronAPI = api;
    return api;
  }

  it('renders browser chrome and waits for dom-ready before reading guest APIs and registering the tab', async () => {
    const register = mock(async (_payload: unknown) => ({ ok: true }));
    installElectronApi({ registerWorkBrowserTab: register });

    const [{ WorkBrowserPanel }, { writeWorkBrowserTabs }] = await Promise.all([
      import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel'),
      import('@/client/lilka/features/projects/views/browser/workBrowserTabsStorage'),
    ]);
    writeWorkBrowserTabs('project-ready', {
      activeTabId: 'tab-example',
      tabs: [{ id: 'tab-example', title: 'Example', url: 'https://example.com/' }],
    });
    const view = await renderWithProviders(<WorkBrowserPanel projectId="project-ready" visible />);
    await act(pause);

    expect(view.container.querySelector('[data-work-surface="browser"]')).toBeTruthy();
    expect(view.container.querySelector('[aria-label="New browser tab"]')).toBeTruthy();

    const guest = view.container.querySelector('webview') as HTMLElement & {
      getWebContentsId?: () => number;
      getTitle?: () => string;
      getURL?: () => string;
    };
    expect(guest).toBeTruthy();

    // Before dom-ready, Electron throws if getWebContentsId() is accessed — panel must not register prematurely.
    guest.getWebContentsId = () => {
      throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted');
    };
    const exampleTab = [...view.container.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('title') === 'Example') as HTMLElement;
    expect(exampleTab).toBeTruthy();
    await view.click(exampleTab);
    await act(pause);
    expect(register).not.toHaveBeenCalled();

    // Once dom-ready fires, the guest registers with its real webContentsId.
    guest.getWebContentsId = () => 42;
    guest.getTitle = () => 'Example';
    guest.getURL = () => guest.getAttribute('src') ?? 'about:blank';
    await act(async () => {
      guest.dispatchEvent(new (dom.getHandle().window.Event)('dom-ready') as unknown as Event);
      await pause();
    });

    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0]?.[0]).toMatchObject({
      projectId: 'project-ready',
      webContentsId: 42,
    });
  });

  it('SC09/SC31 mounts only restored active guest first, retires clean guests, preserves protected guests, and cleans host listener', async () => {
    let protectionListener: (state: any) => void = () => {};
    let listenerCount = 0;

    installElectronApi({
      onWorkBrowserGuestProtection: (listener: any) => {
        listenerCount++;
        protectionListener = listener;
        return () => {
          listenerCount--;
        };
      },
    });

    const [{ WorkBrowserPanel }, { writeWorkBrowserTabs }, { t: uiText }] = await Promise.all([
      import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel'),
      import('@/client/lilka/features/projects/views/browser/workBrowserTabsStorage'),
      import('@/client/lilka/i18n'),
    ]);

    const project = 'fixture-lifecycle';
    const tabs = ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => ({ id, url: `http://127.0.0.1/${id}`, title: id }));
    writeWorkBrowserTabs(project, { tabs, activeTabId: 'C' });

    const view = await renderWithProviders(<WorkBrowserPanel projectId={project} visible />);
    const host = view.container;
    const browser = dom.getHandle().window;
    const guestIds = new WeakMap<Element, number>();
    let nextId = 1;

    const ready = async () => {
      await act(async () => {
        for (const guest of host.querySelectorAll('webview')) {
          if (!guestIds.has(guest)) {
            const id = nextId++;
            guestIds.set(guest, id);
            Object.assign(guest, {
              getWebContentsId: () => id,
              getTitle: () => guest.getAttribute('src')?.split('/').at(-1),
              getURL: () => guest.getAttribute('src'),
            });
            guest.dispatchEvent(new browser.Event('dom-ready') as unknown as Event);
          }
        }
        await pause();
      });
    };

    const selectTab = async (label: string) => {
      const tab = [...host.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('title') === label) as HTMLElement;
      expect(tab).toBeTruthy();
      await view.click(tab);
      await ready();
    };

    await act(pause);
    await ready();

    expect(host.querySelectorAll('webview')).toHaveLength(1);
    const original = host.querySelector('webview')!;
    expect(original.getAttribute('src')).toContain('/C');
    const id = guestIds.get(original)!;

    await act(async () => {
      protectionListener({ webContentsId: id, revision: 2, ready: true, dirty: true, audible: false, downloads: 1 });
    });

    for (const label of ['A', 'B', 'D', 'E', 'F']) {
      await selectTab(label);
    }

    expect(host.querySelectorAll('webview')).toHaveLength(4);
    expect(host.contains(original)).toBe(true);
    expect(original.parentElement?.getAttribute('data-guest-protection')).toBe('download');
    expect([...host.querySelectorAll('webview')].filter((node) => node.parentElement?.getAttribute('data-guest-protection') === 'clean')).toHaveLength(3);

    // Stale ready snapshot cannot remove a newer protection latch.
    await act(async () => {
      protectionListener({ webContentsId: id, revision: 1, ready: true, dirty: false, audible: false, downloads: 0 });
    });
    expect(original.parentElement?.getAttribute('data-guest-protection')).toBe('download');

    const tabC = [...host.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('title') === 'C')!;
    await view.click(tabC.querySelector('button') as HTMLButtonElement);

    const closeDialog = document.querySelector('dialog[open]');
    expect(closeDialog).toBeTruthy();
    expect(host.contains(original)).toBe(true);

    const confirmButton = [...closeDialog!.querySelectorAll('button')].find((button) => button.textContent?.trim() === uiText('components.close.7b2006'));
    expect(confirmButton).toBeTruthy();
    await act(async () => {
      confirmButton!.click();
    });

    expect(host.contains(original)).toBe(false);
    expect(host.querySelectorAll('webview')).toHaveLength(3);
    await act(async () => {
      protectionListener({ webContentsId: id, revision: 3, ready: true, dirty: false, audible: false, downloads: 0 });
    });

    await view.unmount();
    expect(listenerCount).toBe(0);
  });

  it('ignores subframe did-navigate-in-page events (e.g. silent OAuth iframes) so they do not hijack the main webview URL', async () => {
    installElectronApi();
    const [{ WorkBrowserPanel }, { readWorkBrowserTabs, writeWorkBrowserTabs }] = await Promise.all([
      import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel'),
      import('@/client/lilka/features/projects/views/browser/workBrowserTabsStorage'),
    ]);

    const projectId = 'project-subframe-guard';
    writeWorkBrowserTabs(projectId, {
      activeTabId: 'tab-teams',
      tabs: [{ id: 'tab-teams', title: 'Microsoft Teams', url: 'https://teams.microsoft.com/v2/' }],
    });

    const view = await renderWithProviders(<WorkBrowserPanel projectId={projectId} visible />);
    await act(pause);
    const webview = view.container.querySelector('webview') as HTMLElement & {
      getWebContentsId?: () => number;
      getTitle?: () => string;
      getURL?: () => string;
    };
    expect(webview).toBeTruthy();
    webview.getWebContentsId = () => 77;
    webview.getTitle = () => 'Microsoft Teams';
    webview.getURL = () => 'https://teams.microsoft.com/v2/';

    const WinEvent = dom.getHandle().window.Event;
    await act(async () => {
      webview.dispatchEvent(new WinEvent('dom-ready') as unknown as Event);
      await pause();
    });

    // Simulate MSAL silent auth iframe navigating to /v2/authv2#code=... (isMainFrame: false).
    await act(async () => {
      const iframeNav = new WinEvent('did-navigate-in-page') as unknown as Event & { url?: string; isMainFrame?: boolean };
      iframeNav.url = 'https://teams.microsoft.com/v2/authv2#code=abc';
      iframeNav.isMainFrame = false;
      webview.dispatchEvent(iframeNav);
      await pause();
    });

    // Main frame URL, tab storage, and webview src must remain untouched on https://teams.microsoft.com/v2/.
    expect(webview.getAttribute('src')).toBe('https://teams.microsoft.com/v2/');
    expect(readWorkBrowserTabs(projectId).tabs[0]?.url).toBe('https://teams.microsoft.com/v2/');

    // A genuine main-frame in-page navigation (isMainFrame: true) updates tab URL without forcing a guest reload.
    await act(async () => {
      webview.getURL = () => 'https://teams.microsoft.com/v2/#/chat';
      const mainNav = new WinEvent('did-navigate-in-page') as unknown as Event & { url?: string; isMainFrame?: boolean };
      mainNav.url = 'https://teams.microsoft.com/v2/#/chat';
      mainNav.isMainFrame = true;
      webview.dispatchEvent(mainNav);
      await pause();
    });
    expect(readWorkBrowserTabs(projectId).tabs[0]?.url).toBe('https://teams.microsoft.com/v2/#/chat');
    expect(webview.getAttribute('src')).toBe('https://teams.microsoft.com/v2/');

    await view.unmount();
  });
});
