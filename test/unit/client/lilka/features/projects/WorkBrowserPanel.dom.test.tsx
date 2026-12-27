import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement, useEffect } from 'react';
import type { Root } from 'react-dom/client';

mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserTabWebview', () => ({
  WorkBrowserTabWebview: ({
    tabId,
    active,
    url,
    onProtectionSnapshot,
  }: {
    tabId: string;
    active: boolean;
    url: string;
    onProtectionSnapshot?: (state: { revision: number; ready: boolean; dirty: boolean; audible: boolean; downloads: number }) => void;
  }) => {
    // biome-ignore lint/correctness/useExhaustiveDependencies: report clean mock guest once on mount
    useEffect(() => {
      onProtectionSnapshot?.({ revision: 1, ready: true, dirty: false, audible: false, downloads: 0 });
    }, []);
    return createElement(
      'div',
      {
        'data-mock-webview': tabId,
        'data-webview-active': String(active),
        'data-webview-url': url,
      },
      url,
    );
  },
}));

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    HTMLElement: happyWindow.HTMLElement,
    HTMLInputElement: happyWindow.HTMLInputElement,
    HTMLButtonElement: happyWindow.HTMLButtonElement,
    Event: happyWindow.Event,
    CustomEvent: happyWindow.CustomEvent,
    StorageEvent: happyWindow.StorageEvent,
    MouseEvent: happyWindow.MouseEvent,
    KeyboardEvent: happyWindow.KeyboardEvent,
    Node: happyWindow.Node,
    localStorage: happyWindow.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.close();
  happyWindow = null;
});

describe('WorkBrowserPanel bookmark selector, new-tab flow, and minimal footer', () => {
  it('opens directly on the bookmarks selector without seeding a default start page, opens bookmarks in new tabs, and returns when closing the last tab', async () => {
    const { createRoot } = await import('react-dom/client');
    const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
    const { createWorkBrowserBookmark, createWorkBrowserFolder, readWorkBrowserFavorites } = await import(
      '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage'
    );

    const projectId = 'proj-browser-1';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => {
      root.render(createElement(WorkBrowserPanel, { projectId, visible: true }));
    });

    // 1. Pinned globe tab has compact 38px width matching Files and Terminal
    const pinnedHomeTab = host.querySelector('[data-browser-home-tab="true"]') as HTMLElement;
    expect(pinnedHomeTab).not.toBeNull();
    expect(pinnedHomeTab.style.width).toBe('38px');
    expect(pinnedHomeTab.style.minWidth).toBe('38px');
    expect(pinnedHomeTab.style.maxWidth).toBe('38px');
    expect(pinnedHomeTab.style.flex).toBe('0 0 38px');

    // 2. Fixed bottom bar uses WorkSidePanelFooter and contains ONLY Back, Forward, Reload, and URL input
    const footer = host.querySelector('[data-work-panel-footer="true"]') as HTMLElement;
    expect(footer).not.toBeNull();
    const footerButtons = [...footer.querySelectorAll('button')].map((btn) => btn.getAttribute('aria-label'));
    expect(footerButtons).toEqual(['Back', 'Forward', 'Reload']);
    expect(footer.querySelector('input')).not.toBeNull();

    // 3. No homepage tab is auto-seeded: starts directly on the bookmarks selector with 0 tabs and no open-tabs section
    expect(host.querySelector('[data-browser-home-view="true"]')).not.toBeNull();
    expect(host.querySelector('[data-mock-webview]')).toBeNull();
    expect(host.querySelector('[data-browser-home-tabs-section="true"]')).toBeNull();
    expect(host.querySelector('[data-browser-home-bookmarks-section="true"]')).not.toBeNull();
    expect(host.querySelector('[data-browser-home-bookmarks-section="true"]')?.textContent).toContain('No bookmarks saved for this project yet.');

    // 4. Adding bookmarks (including inside a folder) shows all bookmarks immediately and clicking opens a new tab
    await act(async () => {
      createWorkBrowserBookmark(projectId, 'Lilka Docs', 'https://lilka.tech/docs');
      const folder = createWorkBrowserFolder(projectId, 'Tools');
      createWorkBrowserBookmark(projectId, 'Status Page', 'https://status.lilka.tech', folder?.id);
    });
    const bookmarkButtons = [...host.querySelectorAll<HTMLButtonElement>('[data-browser-home-bookmark]')];
    expect(bookmarkButtons).toHaveLength(2);
    expect(bookmarkButtons.map((btn) => btn.textContent)).toEqual([expect.stringContaining('Lilka Docs'), expect.stringContaining('Status Page')]);

    await act(async () => bookmarkButtons[0]?.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).toBeNull();
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(1);
    expect(host.querySelector('[data-mock-webview]')?.getAttribute('data-webview-url')).toBe('https://lilka.tech/docs');

    // 5. Clicking '+' opens the bookmarks selector (not Google) and choosing another bookmark opens a second tab
    const addTabBtn = host.querySelector('[aria-label="New browser tab"]') as HTMLButtonElement;
    expect(addTabBtn).not.toBeNull();
    await act(async () => addTabBtn.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(1);

    const statusBookmarkBtn = [...host.querySelectorAll<HTMLButtonElement>('[data-browser-home-bookmark]')].find((btn) =>
      btn.textContent?.includes('Status Page'),
    );
    expect(statusBookmarkBtn).toBeDefined();
    await act(async () => statusBookmarkBtn?.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).toBeNull();
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(2);
    expect(host.querySelector('[data-webview-active="true"]')?.getAttribute('data-webview-url')).toBe('https://status.lilka.tech/');

    // 6. Closing all open tabs (including the last one) returns to the bookmarks selector
    for (let i = 0; i < 2; i += 1) {
      const closeBtn = host.querySelector('.lk-browser-tab__close') as HTMLButtonElement;
      expect(closeBtn).not.toBeNull();
      await act(async () => closeBtn.click());
    }
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(0);
    expect(host.querySelector('[data-browser-home-view="true"]')).not.toBeNull();

    // 7. Inline Settings -> Bookmarks tab allows removing a bookmark
    const settingsTab = host.querySelector('[data-browser-home-settings-tab="true"]') as HTMLButtonElement;
    expect(settingsTab).not.toBeNull();
    await act(async () => settingsTab.click());
    expect(host.querySelector('[data-browser-home-settings="true"]')).not.toBeNull();

    const bookmarksProfileTab = [...host.querySelectorAll<HTMLButtonElement>('[data-browser-home-settings="true"] [role="tab"]')].find((tab) =>
      tab.textContent?.includes('Bookmarks'),
    );
    expect(bookmarksProfileTab).toBeDefined();
    await act(async () => bookmarksProfileTab?.click());
    expect(host.querySelector('[data-browser-home-settings="true"]')?.textContent).toContain('Lilka Docs');

    const deleteBookmarkBtn = host.querySelector('button[aria-label="Delete bookmark"]') as HTMLButtonElement;
    expect(deleteBookmarkBtn).not.toBeNull();
    await act(async () => deleteBookmarkBtn.click());
    expect(readWorkBrowserFavorites(projectId).roots).toHaveLength(1);
  });

  it('opens a new tab from the URL input when on the bookmarks view and lets users bookmark the active tab or jump to Manage bookmarks', async () => {
    const { createRoot } = await import('react-dom/client');
    const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
    const { readWorkBrowserFavorites } = await import('@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage');

    const projectId = 'proj-browser-2';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => {
      root.render(createElement(WorkBrowserPanel, { projectId, visible: true }));
    });

    // Empty state CTA opens inline Settings directly on the Bookmarks tab
    const manageBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.includes('Manage bookmarks'));
    expect(manageBtn).toBeDefined();
    await act(async () => manageBtn?.click());
    expect(host.querySelector('[data-browser-home-settings="true"]')).not.toBeNull();
    expect(host.querySelector('[data-browser-home-settings="true"] [role="tab"][aria-selected="true"]')?.textContent).toContain('Bookmarks');

    // Navigate via toolbar URL input -> opens first tab and exits bookmarks view
    const input = host.querySelector<HTMLInputElement>('[data-work-panel-footer="true"] input');
    expect(input).not.toBeNull();
    const setInputValue = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(happyWindow!.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input!.dispatchEvent(new happyWindow!.Event('input', { bubbles: true }) as unknown as Event);
    };
    await act(async () => {
      setInputValue('https://first.example.com');
    });
    await act(async () => {
      input!.dispatchEvent(new happyWindow!.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event);
    });
    expect(host.querySelector('[data-browser-home-view="true"]')).toBeNull();
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(1);
    expect(host.querySelector('[data-webview-active="true"]')?.getAttribute('data-webview-url')).toBe('https://first.example.com/');

    // Click '+' to open bookmarks view -> bookmark active page with star button, then submit second URL to open a second tab
    const addTabBtn = host.querySelector('[aria-label="New browser tab"]') as HTMLButtonElement;
    await act(async () => addTabBtn.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).not.toBeNull();

    const saveBtn = host.querySelector('button[aria-label="Bookmark current page"]') as HTMLButtonElement;
    expect(saveBtn).not.toBeNull();
    await act(async () => saveBtn.click());
    expect(readWorkBrowserFavorites(projectId).roots).toHaveLength(1);
    expect(saveBtn.disabled).toBe(true);

    await act(async () => {
      setInputValue('https://second.example.com');
    });
    await act(async () => {
      input!.dispatchEvent(new happyWindow!.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event);
    });
    expect(host.querySelectorAll('[data-mock-webview]')).toHaveLength(2);
    expect(host.querySelector('[data-webview-active="true"]')?.getAttribute('data-webview-url')).toBe('https://second.example.com/');
  });
});
