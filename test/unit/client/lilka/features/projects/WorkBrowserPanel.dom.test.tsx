import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserTabWebview', () => ({
  WorkBrowserTabWebview: ({ tabId, active, url }: { tabId: string; active: boolean; url: string }) =>
    createElement(
      'div',
      {
        'data-mock-webview': tabId,
        'data-webview-active': String(active),
        'data-webview-url': url,
      },
      url,
    ),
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

describe('WorkBrowserPanel pinned home view, Bookmarks tab, and minimal footer', () => {
  it('renders a compact 38px pinned globe tab, minimal navigation+URL footer, and main list with open tabs, bookmarks, and inline Settings', async () => {
    const { createRoot } = await import('react-dom/client');
    const { WorkBrowserPanel } = await import('@/client/lilka/features/projects/views/browser/WorkBrowserPanel');
    const { createWorkBrowserBookmark, readWorkBrowserFavorites } = await import('@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage');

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
    expect(footer.querySelector('button[aria-label="Profile & Data"]')).toBeNull();
    expect(footer.querySelector('button[aria-label="Toggle DevTools"]')).toBeNull();
    expect(footer.querySelector('button[aria-label="WebMCP"]')).toBeNull();

    // 3. Click pinned globe tab -> opens main list view with Open tabs; Bookmarks hidden when empty
    await act(async () => pinnedHomeTab.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).not.toBeNull();
    expect(host.querySelector('[data-browser-home-tabs-section="true"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-browser-home-open-tab]')).toHaveLength(1);
    expect(host.querySelector('[data-browser-home-bookmarks-section="true"]')).toBeNull();

    // 4. Adding a bookmark reveals the Bookmarks section live and clicking it navigates + exits home view
    await act(async () => {
      createWorkBrowserBookmark(projectId, 'Lilka Docs', 'https://lilka.tech/docs');
    });
    const bookmarksSection = host.querySelector('[data-browser-home-bookmarks-section="true"]');
    expect(bookmarksSection).not.toBeNull();
    expect(bookmarksSection?.textContent).toContain('Lilka Docs');

    const bookmarkBtn = host.querySelector('[data-browser-home-bookmark]') as HTMLButtonElement;
    expect(bookmarkBtn).not.toBeNull();
    await act(async () => bookmarkBtn.click());
    expect(host.querySelector('[data-browser-home-view="true"]')).toBeNull();
    expect(host.querySelector('[data-mock-webview]')?.getAttribute('data-webview-url')).toBe('https://lilka.tech/docs');

    // 5. Return to home view and switch to inline Settings -> Bookmarks tab allows removing bookmark
    await act(async () => pinnedHomeTab.click());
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
    expect(readWorkBrowserFavorites(projectId).roots).toHaveLength(0);
  });
});
