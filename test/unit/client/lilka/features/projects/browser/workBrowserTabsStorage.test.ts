import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import {
  createDefaultWorkBrowserTabs,
  createWorkBrowserTab,
  getWorkBrowserTabsStorageKey,
  readWorkBrowserTabs,
  writeWorkBrowserTabs,
} from '@/client/lilka/features/projects/views/browser/workBrowserTabsStorage';

const previousWindow = globalThis.window;
const previousStorage = globalThis.localStorage;
let browser: Window;

beforeEach(() => {
  browser = new Window({ url: 'http://localhost/' });
  Object.assign(globalThis, { window: browser, localStorage: browser.localStorage });
});

afterEach(() => {
  Object.assign(globalThis, { window: previousWindow, localStorage: previousStorage });
});

describe('workBrowserTabsStorage', () => {
  it('stores tabs and active tab per project', () => {
    expect(getWorkBrowserTabsStorageKey('p1')).toBe('lilka:work-browser-tabs:project:p1');
    const tab = createWorkBrowserTab('https://a.example/', 'A');
    expect(tab).not.toBeNull();
    writeWorkBrowserTabs('p1', { tabs: [tab!], activeTabId: tab!.id });
    writeWorkBrowserTabs('p2', { tabs: [createWorkBrowserTab('https://b.example/')!], activeTabId: null });

    expect(readWorkBrowserTabs('p1').tabs[0]?.url).toBe('https://a.example/');
    expect(readWorkBrowserTabs('p2').tabs[0]?.url).toBe('https://b.example/');
  });

  it('seeds a default tab from fallback url', () => {
    const seeded = createDefaultWorkBrowserTabs('p1', 'https://start.example/');
    expect(seeded.tabs).toHaveLength(1);
    expect(seeded.tabs[0]?.url).toBe('https://start.example/');
    expect(seeded.activeTabId).toBe(seeded.tabs[0]?.id);
  });
});
