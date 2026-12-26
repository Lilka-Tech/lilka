import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkBrowserProfileDialog } from '@/client/lilka/features/projects/views/browser/profile/WorkBrowserProfileDialog';
import { readWorkBrowserFavorites } from '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage';

describe('WorkBrowserProfileDialog (DOM)', () => {
  let window: Window;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window = new Window();
    (globalThis as typeof globalThis & { window: Window; document: Document; localStorage: Storage }).window = window;
    (globalThis as typeof globalThis & { window: Window; document: Document; localStorage: Storage }).document = window.document;
    (globalThis as typeof globalThis & { window: Window; document: Document; localStorage: Storage }).localStorage = window.localStorage;
    container = window.document.createElement('div');
    window.document.body.appendChild(container);
    root = createRoot(container);
    window.localStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    window.close();
  });

  it('renders profile stats, browser import wizard (Dia/Safari), cookies inspector, and agent audit log', async () => {
    const executeImport = mock(async () => ({
      ok: true,
      source: 'dia' as const,
      profileName: 'Trabalho',
      importedCookies: 14,
      skippedCookies: 0,
      importedBookmarks: 1,
      importedHistory: 42,
      importedLocalStorageOrigins: 2,
      bookmarksTree: [{ kind: 'bookmark' as const, id: 'b1', title: 'Lilka App', url: 'https://app.lilka.ai' }],
      warnings: [],
      accessStatus: 'ready' as const,
    }));

    (window as unknown as { electronAPI?: Record<string, unknown> }).electronAPI = {
      isElectron: true,
      onWorkBrowserAgentActivity: () => () => {},
      getWorkBrowserWebMcpStatus: async () => ({ enabled: false, requested: false, environmentOverride: false, restartRequired: false }),
      workBrowserProfile: {
        get: async () => ({
          projectId: 'proj-ui',
          label: 'Staging',
          homeUrl: 'https://staging.example.com',
          userAgentMode: 'chrome_compatible',
          customUserAgent: '',
          defaultHeaders: {},
          agentAccessPaused: false,
          blockedAgentDomains: [],
          lastImport: null,
          updatedAt: new Date().toISOString(),
        }),
        update: async (_id: string, patch: Record<string, unknown>) => ({
          projectId: 'proj-ui',
          label: String(patch.label ?? 'Staging'),
          homeUrl: (patch.homeUrl as string | null) ?? null,
          userAgentMode: 'chrome_compatible',
          customUserAgent: '',
          defaultHeaders: {},
          agentAccessPaused: false,
          blockedAgentDomains: [],
          lastImport: null,
          updatedAt: new Date().toISOString(),
        }),
        stats: async () => ({
          projectId: 'proj-ui',
          partition: 'persist:lilka-project-browser:proj-ui',
          storagePath: '/tmp/p',
          diskBytes: 4096,
          cookieCount: 14,
          domainCount: 3,
          topDomains: [{ domain: 'github.com', cookies: 8 }],
          historyCount: 42,
          auditCount: 1,
          activeTabCount: 1,
          pendingLocalStorageOrigins: 0,
        }),
        clear: async () => ({ ok: true }),
        listCookies: async () => [
          {
            domain: '.github.com',
            name: 'user_session',
            value: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig123456',
            path: '/',
            secure: true,
            httpOnly: true,
            session: false,
          },
        ],
        setCookie: async () => ({ ok: true }),
        deleteCookies: async () => ({ removed: 1 }),
        listHistory: async () => [],
        listAudit: async () => [
          {
            id: 'a1',
            timestamp: new Date().toISOString(),
            command: 'extract_auth_tokens',
            category: 'auth_tokens',
            domain: 'github.com',
            ok: true,
            summary: 'Extract auth/JWT tokens (github.com)',
          },
        ],
        clearAudit: async () => ({ ok: true }),
        detectBrowsers: async () => [
          {
            browserId: 'dia',
            displayName: 'Dia',
            available: true,
            accessStatus: 'ready',
            keychainPromptExpected: true,
            profiles: [{ id: 'Default', name: 'Trabalho', path: '/tmp/dia' }],
          },
          {
            browserId: 'safari',
            displayName: 'Safari',
            available: true,
            accessStatus: 'needs_full_disk_access',
            accessDetail: 'Grant Full Disk Access',
            profiles: [{ id: 'default', name: 'Safari (Default)', path: '/tmp/safari' }],
          },
        ],
        previewImport: async () => ({
          browserId: 'dia',
          profileId: 'Default',
          profileName: 'Trabalho',
          cookieCount: 14,
          bookmarkCount: 1,
          historyCount: 42,
          localStorageOriginCount: 2,
          domains: [{ domain: 'github.com', cookies: 8, localStorageKeys: 3 }],
          warnings: [],
          accessStatus: 'ready',
        }),
        executeImport,
        pickImportFile: async () => null,
        importFile: async () => executeImport(),
        openFullDiskAccessSettings: async () => ({ ok: true }),
      },
    };

    await act(async () => {
      root.render(<WorkBrowserProfileDialog open projectId="proj-ui" onClose={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(container.textContent).toContain('persist:lilka-project-browser:proj-ui');

    // Switch to Import Data tab and run import
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    expect(tabs).toHaveLength(5);
    await act(async () => {
      tabs[2].click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.textContent).toContain('Dia');
    expect(container.textContent).toContain('Safari');

    const importButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Import into Project Profile'),
    ) as HTMLButtonElement;
    expect(importButton).toBeTruthy();
    await act(async () => {
      importButton.click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(executeImport).toHaveBeenCalledTimes(1);
    const favs = readWorkBrowserFavorites('proj-ui');
    expect(favs.roots).toHaveLength(1);

    // Switch to Bookmarks tab and verify imported bookmark appears directly at root
    await act(async () => {
      tabs[1].click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.textContent).toContain('Lilka App');
    expect(container.textContent).not.toContain('Dia (Trabalho)');

    // Switch to Cookies tab
    await act(async () => {
      tabs[3].click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.textContent).toContain('user_session');
    expect(container.textContent).toContain('JWT');

    // Switch to Agent Activity tab
    await act(async () => {
      tabs[4].click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.textContent).toContain('extract_auth_tokens');
  });
});
