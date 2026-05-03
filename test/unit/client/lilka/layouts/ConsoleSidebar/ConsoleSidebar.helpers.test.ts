import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  CONSOLE_NAV_ITEMS,
  CONSOLE_NAV_STORAGE_KEY,
  DEFAULT_CONSOLE_NAV,
  readStoredConsoleNav,
  writeStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers';

function installLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
}

describe('ConsoleSidebar helpers', () => {
  beforeEach(() => {
    installLocalStorage();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('includes appearance as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'appearance' && item.label === 'Aparência')).toBe(true);
  });

  it('includes ai as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'ai' && item.label === 'AI')).toBe(true);
  });

  it('includes mcp as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'mcp' && item.label === 'MCP')).toBe(true);
  });

  it('includes tools as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'tools' && item.label === 'Tools')).toBe(true);
  });

  it('does not include agent or agency management in console navigation', () => {
    const navIds = CONSOLE_NAV_ITEMS.map((item) => item.id as string);

    expect(navIds.includes('agents')).toBe(false);
    expect(navIds.includes('agencies')).toBe(false);
  });

  it('persists appearance as the selected console nav', () => {
    writeStoredConsoleNav('appearance');

    expect(globalThis.localStorage.getItem(CONSOLE_NAV_STORAGE_KEY)).toBe('appearance');
    expect(readStoredConsoleNav()).toBe('appearance');
  });

  it('migrates the old settings nav to appearance', () => {
    globalThis.localStorage.setItem(CONSOLE_NAV_STORAGE_KEY, 'settings');

    expect(readStoredConsoleNav()).toBe('appearance');
  });

  it('migrates old agent and agency nav values to the default console nav', () => {
    globalThis.localStorage.setItem(CONSOLE_NAV_STORAGE_KEY, 'agents');
    expect(readStoredConsoleNav()).toBe(DEFAULT_CONSOLE_NAV);

    globalThis.localStorage.setItem(CONSOLE_NAV_STORAGE_KEY, 'agencies');
    expect(readStoredConsoleNav()).toBe(DEFAULT_CONSOLE_NAV);
  });

  it('persists mcp as the selected console nav', () => {
    writeStoredConsoleNav('mcp');

    expect(globalThis.localStorage.getItem(CONSOLE_NAV_STORAGE_KEY)).toBe('mcp');
    expect(readStoredConsoleNav()).toBe('mcp');
  });

  it('persists tools as the selected console nav', () => {
    writeStoredConsoleNav('tools');

    expect(globalThis.localStorage.getItem(CONSOLE_NAV_STORAGE_KEY)).toBe('tools');
    expect(readStoredConsoleNav()).toBe('tools');
  });

  it('falls back to the default nav for stale values', () => {
    globalThis.localStorage.setItem(CONSOLE_NAV_STORAGE_KEY, 'billing');

    expect(readStoredConsoleNav()).toBe(DEFAULT_CONSOLE_NAV);
  });
});
