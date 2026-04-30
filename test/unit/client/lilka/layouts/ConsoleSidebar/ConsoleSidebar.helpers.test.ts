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

  it('includes settings as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'settings' && item.label === 'Configurações')).toBe(true);
  });

  it('includes mcp as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'mcp' && item.label === 'MCP')).toBe(true);
  });

  it('includes tools as a console navigation item', () => {
    expect(CONSOLE_NAV_ITEMS.some((item) => item.id === 'tools' && item.label === 'Tools')).toBe(true);
  });

  it('persists settings as the selected console nav', () => {
    writeStoredConsoleNav('settings');

    expect(globalThis.localStorage.getItem(CONSOLE_NAV_STORAGE_KEY)).toBe('settings');
    expect(readStoredConsoleNav()).toBe('settings');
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
