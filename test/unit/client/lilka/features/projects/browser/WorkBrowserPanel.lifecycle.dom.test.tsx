import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

const browser = new Window({ url: 'http://127.0.0.1/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  localStorage: browser.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});
let protectionListener: (state: any) => void = () => {};
let listenerCount = 0;
(browser as any).electronAPI = {
  ensureWorkBrowserProfile: async () => ({ migrated: false }),
  registerWorkBrowserTab: async () => ({ ok: true }),
  updateWorkBrowserTab: async () => ({ ok: true }),
  unregisterWorkBrowserTab: async () => ({ ok: true }),
  onWorkBrowserGuestProtection: (listener: any) => {
    listenerCount++;
    protectionListener = listener;
    return () => {
      listenerCount--;
    };
  },
  getWorkBrowserGuestProtection: async (id: number) => ({ webContentsId: id, revision: 1, ready: true, dirty: false, audible: false, downloads: 0 }),
  onWorkBrowserAgentActivity: () => () => {},
  onWorkBrowserAgentOpenTab: () => () => {},
  onWorkBrowserAgentFocusTab: () => () => {},
};
const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
const { writeWorkBrowserTabs } = await import('@/client/lilka/features/projects/views/browser/workBrowserTabsStorage');
const { t: uiText } = await import('@/client/lilka/i18n');
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
test('SC09/SC31 actual browser panel mounts only restored active first, retires clean guests, keeps protected identities and cleans host listener', async () => {
  const project = 'fixture-lifecycle';
  const tabs = ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => ({ id, url: `http://127.0.0.1/${id}`, title: id }));
  writeWorkBrowserTabs(project, { tabs, activeTabId: 'C' });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const guestIds = new WeakMap<Element, number>();
  let nextId = 1;
  const ready = async () => {
    await act(async () => {
      for (const guest of host.querySelectorAll('webview'))
        if (!guestIds.has(guest)) {
          const id = nextId++;
          guestIds.set(guest, id);
          Object.assign(guest, {
            getWebContentsId: () => id,
            getTitle: () => guest.getAttribute('src')?.split('/').at(-1),
            getURL: () => guest.getAttribute('src'),
          });
          guest.dispatchEvent(new browser.Event('dom-ready'));
        }
      await pause();
    });
  };
  const select = async (label: string) => {
    await act(() => {
      const tab = [...host.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('title') === label) as HTMLElement;
      expect(tab).toBeTruthy();
      tab.click();
    });
    await ready();
  };
  try {
    await act(async () => {
      root.render(createElement(WorkBrowserPanel, { projectId: project, visible: true }));
      await pause();
    });
    await ready();
    expect(host.querySelectorAll('webview')).toHaveLength(1);
    const original = host.querySelector('webview')!;
    expect(original.getAttribute('src')).toContain('/C');
    const id = guestIds.get(original)!;
    await act(() => protectionListener({ webContentsId: id, revision: 2, ready: true, dirty: true, audible: false, downloads: 1 }));
    for (const label of ['A', 'B', 'D', 'E', 'F']) await select(label);
    expect(host.querySelectorAll('webview')).toHaveLength(4);
    expect(host.contains(original)).toBe(true);
    expect(original.parentElement?.getAttribute('data-guest-protection')).toBe('download');
    expect([...host.querySelectorAll('webview')].filter((node) => node.parentElement?.getAttribute('data-guest-protection') === 'clean')).toHaveLength(3);
    // Stale ready snapshot cannot remove a newer protection latch.
    await act(() => protectionListener({ webContentsId: id, revision: 1, ready: true, dirty: false, audible: false, downloads: 0 }));
    expect(original.parentElement?.getAttribute('data-guest-protection')).toBe('download');
    const c = [...host.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('title') === 'C')!;
    await act(() => {
      (c.querySelector('button') as HTMLButtonElement).click();
    });
    const closeDialog = document.querySelector('dialog[open]');
    expect(closeDialog).toBeTruthy();
    // Protected guest stays alive until the user confirms the close.
    expect(host.contains(original)).toBe(true);
    await act(() => {
      const confirmButton = [...closeDialog!.querySelectorAll('button')].find((button) => button.textContent?.trim() === uiText('components.close.7b2006'));
      expect(confirmButton).toBeTruthy();
      confirmButton!.click();
    });
    expect(host.contains(original)).toBe(false);
    expect(host.querySelectorAll('webview')).toHaveLength(3);
    await act(() => protectionListener({ webContentsId: id, revision: 3, ready: true, dirty: false, audible: false, downloads: 0 }));
  } finally {
    await act(() => root.unmount());
    host.remove();
  }
  expect(listenerCount).toBe(0);
});
