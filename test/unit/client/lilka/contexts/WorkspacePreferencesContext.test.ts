import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  normalizeWorkspacePreferences,
  readStoredPreferences,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
} from '@/client/lilka/contexts/WorkspacePreferencesContext';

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

describe('WorkspacePreferencesContext helpers', () => {
  beforeEach(() => {
    installLocalStorage();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('keeps default workspace preferences complete', () => {
    expect(DEFAULT_WORKSPACE_PREFERENCES).toEqual({
      workspaceNavPlacement: 'left',
      codeActivityPlacement: 'left',
      codeChatPlacement: 'right',
      codePanelPlacement: 'bottom',
      codeHideConfiguredFiles: true,
      codeShowGitIgnoredFiles: false,
      codeHiddenFilePatterns: ['node_modules', '.git', '.DS_Store', 'dist', 'build', '.cache', '.next', '.nuxt'],
      codeExplorerViewMode: 'tree',
      codeExplorerTreeDensity: 'default',
      workShowGitTab: true,
    });
  });

  it('falls back when stored preferences are empty or invalid JSON', () => {
    expect(readStoredPreferences()).toEqual(DEFAULT_WORKSPACE_PREFERENCES);

    globalThis.localStorage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, '{bad json');

    expect(readStoredPreferences()).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it('keeps valid fields and discards invalid or unknown stored values', () => {
    const preferences = normalizeWorkspacePreferences({
      workspaceNavPlacement: 'top',
      codeActivityPlacement: 'floating',
      codeChatPlacement: 'left',
      codePanelPlacement: 'right',
      codeHideConfiguredFiles: false,
      codeShowGitIgnoredFiles: 'yes',
      codeHiddenFilePatterns: ['node_modules', 42, '.cache'],
      codeExplorerViewMode: 'grid',
      codeExplorerTreeDensity: 'comfortable',
      workShowGitTab: false,
      stalePreference: 'remove-me',
    });

    expect(preferences).toEqual({
      ...DEFAULT_WORKSPACE_PREFERENCES,
      workspaceNavPlacement: 'top',
      codeChatPlacement: 'left',
      codePanelPlacement: 'right',
      codeHideConfiguredFiles: false,
      codeHiddenFilePatterns: ['node_modules', '.cache'],
      codeExplorerViewMode: 'grid',
      codeExplorerTreeDensity: 'comfortable',
      workShowGitTab: false,
    });
    expect('stalePreference' in preferences).toBe(false);
  });

  it('migrates old persisted payloads by adding missing defaults', () => {
    globalThis.localStorage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify({ codeChatPlacement: 'bottom' }));

    expect(readStoredPreferences()).toEqual({
      ...DEFAULT_WORKSPACE_PREFERENCES,
      codeChatPlacement: 'bottom',
    });
  });
});
