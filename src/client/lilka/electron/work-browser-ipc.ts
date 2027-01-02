import { dialog, type IpcMainInvokeEvent, ipcMain, shell, webContents } from 'electron';
import { getWorkBrowserPartition, isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import type {
  BrowserFileImportKind,
  BrowserImportSelection,
  WorkBrowserClearScope,
  WorkBrowserCookieRecord,
  WorkBrowserImportSourceId,
  WorkBrowserProfilePatch,
  WorkBrowserProfileStats,
} from '../features/projects/views/browser/workBrowserProfile.types';
import { detectExternalBrowsers } from './importers/browser-detector';
import { executeExternalBrowserImport, executeFileBrowserImport, previewExternalBrowserImport } from './importers/browser-import-orchestrator';
import { registerWorkBrowserAutofillIpcHandlers, unregisterWorkBrowserAutofillIpcHandlers } from './work-browser-autofill-ipc';
import { getActiveWorkBrowserCollab, resolveWorkBrowserCollabFromUi } from './work-browser-collab';
import { closeHeadlessWorkBrowser } from './work-browser-headless';
import {
  clearPendingBookmarkImports,
  clearPendingLocalStorageSeeds,
  clearWorkBrowserAuditEntries,
  clearWorkBrowserHistory,
  consumePendingBookmarkImports,
  listWorkBrowserAuditEntries,
  listWorkBrowserHistory,
  measureDirectoryBytes,
  readPendingLocalStorageSeeds,
  readWorkBrowserProfileConfig,
  updateWorkBrowserProfileConfig,
} from './work-browser-profile-store';
import { applyWorkBrowserSessionConfig, getConfiguredWorkBrowserSession, workBrowserContentsPartition } from './work-browser-session';
import { listWorkBrowserTabs } from './work-browser-tab-registry';
import { clearWorkBrowserTelemetry } from './work-browser-telemetry';

const WORK_BROWSER_IPC_CHANNELS = [
  'work-browser-profile-get',
  'work-browser-profile-update',
  'work-browser-profile-stats',
  'work-browser-profile-clear',
  'work-browser-cookies-list',
  'work-browser-cookies-set',
  'work-browser-cookies-delete',
  'work-browser-history-list',
  'work-browser-audit-list',
  'work-browser-audit-clear',
  'work-browser-import-detect',
  'work-browser-import-preview',
  'work-browser-import-execute',
  'work-browser-import-pick-file',
  'work-browser-import-file',
  'work-browser-bookmarks-consume-pending',
  'work-browser-open-fda-settings',
  'work-browser-open-devtools',
  'work-browser-collab-status',
  'work-browser-collab-resolve',
] as const;

function assertTrustedWindowSender(event: IpcMainInvokeEvent): void {
  if (event?.sender && typeof event.sender.getType === 'function' && event.sender.getType() === 'webview') {
    throw new Error('Work Browser profile IPC cannot be called from a guest webview');
  }
}

function assertProjectId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Valid projectId is required');
  return value.trim();
}

function toCookieRecord(cookie: Electron.Cookie): WorkBrowserCookieRecord {
  return {
    domain: cookie.domain ?? '',
    name: cookie.name,
    value: cookie.value,
    path: cookie.path ?? '/',
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly),
    session: Boolean(cookie.session),
    sameSite: cookie.sameSite,
    ...(cookie.expirationDate !== undefined ? { expirationDate: cookie.expirationDate } : {}),
  };
}

export function registerWorkBrowserIpcHandlers(): void {
  ipcMain.handle('work-browser-profile-get', (event, projectId: unknown) => {
    assertTrustedWindowSender(event);
    return readWorkBrowserProfileConfig(assertProjectId(projectId));
  });

  ipcMain.handle('work-browser-profile-update', (event, payload: { projectId?: unknown; patch?: WorkBrowserProfilePatch }) => {
    assertTrustedWindowSender(event);
    const projectId = assertProjectId(payload?.projectId);
    const updated = updateWorkBrowserProfileConfig(projectId, payload?.patch ?? {});
    try {
      const targetSession = getConfiguredWorkBrowserSession(projectId);
      applyWorkBrowserSessionConfig(targetSession, projectId);
    } catch {
      /* session applies on next open */
    }
    return updated;
  });

  ipcMain.handle('work-browser-profile-stats', async (event, projectId: unknown): Promise<WorkBrowserProfileStats> => {
    assertTrustedWindowSender(event);
    const id = assertProjectId(projectId);
    const targetSession = getConfiguredWorkBrowserSession(id);
    const cookies = targetSession.cookies ? await targetSession.cookies.get({}) : [];
    const byDomain = new Map<string, number>();
    for (const c of cookies) {
      const host = (c.domain ?? '').toLowerCase().replace(/^\.+/, '');
      if (!host) continue;
      byDomain.set(host, (byDomain.get(host) ?? 0) + 1);
    }
    const topDomains = [...byDomain.entries()]
      .map(([domain, count]) => ({ domain, cookies: count }))
      .sort((a, b) => b.cookies - a.cookies)
      .slice(0, 25);

    return {
      projectId: id,
      partition: getWorkBrowserPartition(id),
      storagePath: targetSession.storagePath ?? null,
      diskBytes: measureDirectoryBytes(targetSession.storagePath),
      cookieCount: cookies.length,
      domainCount: byDomain.size,
      topDomains,
      historyCount: listWorkBrowserHistory(id, undefined, 2000).length,
      auditCount: listWorkBrowserAuditEntries(id, 500).length,
      activeTabCount: listWorkBrowserTabs(id).length,
      pendingLocalStorageOrigins: readPendingLocalStorageSeeds(id).length,
    };
  });

  ipcMain.handle('work-browser-profile-clear', async (event, payload: { projectId?: unknown; scope?: WorkBrowserClearScope }) => {
    assertTrustedWindowSender(event);
    const id = assertProjectId(payload?.projectId);
    const scope = payload?.scope ?? {};
    const targetSession = getConfiguredWorkBrowserSession(id);

    if (scope.all) {
      closeHeadlessWorkBrowser(id);
      if (typeof targetSession.clearStorageData === 'function') await targetSession.clearStorageData();
      if (typeof targetSession.clearCache === 'function') await targetSession.clearCache();
      clearWorkBrowserHistory(id);
      clearWorkBrowserAuditEntries(id);
      clearPendingLocalStorageSeeds(id);
      clearPendingBookmarkImports(id);
      clearWorkBrowserTelemetry(id);
      return { ok: true };
    }

    const storages: Array<'cookies' | 'localstorage' | 'indexdb' | 'serviceworkers' | 'cachestorage'> = [];
    if (scope.cookies) storages.push('cookies');
    if (scope.storage) storages.push('localstorage', 'indexdb', 'serviceworkers', 'cachestorage');
    if (storages.length > 0 && typeof targetSession.clearStorageData === 'function') {
      await targetSession.clearStorageData({ storages });
    }
    if (scope.cache && typeof targetSession.clearCache === 'function') {
      await targetSession.clearCache();
    }
    if (scope.storage) clearPendingLocalStorageSeeds(id);
    if (scope.history) clearWorkBrowserHistory(id);
    if (scope.audit) clearWorkBrowserAuditEntries(id);
    if (scope.cookies || scope.storage) clearWorkBrowserTelemetry(id);
    return { ok: true };
  });

  ipcMain.handle('work-browser-cookies-list', async (event, payload: { projectId?: unknown; domain?: string; query?: string }) => {
    assertTrustedWindowSender(event);
    const id = assertProjectId(payload?.projectId);
    const targetSession = getConfiguredWorkBrowserSession(id);
    const all = targetSession.cookies ? await targetSession.cookies.get(payload?.domain ? { domain: payload.domain } : {}) : [];
    const q = payload?.query?.trim().toLowerCase() ?? '';
    return all
      .filter((cookie) => !q || (cookie.domain ?? '').toLowerCase().includes(q) || cookie.name.toLowerCase().includes(q))
      .map(toCookieRecord)
      .sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
  });

  ipcMain.handle(
    'work-browser-cookies-set',
    async (
      event,
      payload: {
        projectId?: unknown;
        cookie: {
          domain: string;
          name: string;
          value: string;
          path?: string;
          secure?: boolean;
          httpOnly?: boolean;
          sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
          expirationDate?: number;
        };
      },
    ) => {
      assertTrustedWindowSender(event);
      const id = assertProjectId(payload?.projectId);
      const cookie = payload?.cookie;
      if (!cookie?.domain?.trim() || !cookie?.name?.trim()) throw new Error('Cookie domain and name are required');
      const targetSession = getConfiguredWorkBrowserSession(id);
      const cleanDomain = cookie.domain.trim().replace(/^\.+/, '');
      const path = cookie.path?.trim() || '/';
      const url = `${cookie.secure !== false ? 'https' : 'http'}://${cleanDomain}${path}`;
      await targetSession.cookies.set({
        url,
        name: cookie.name.trim(),
        value: cookie.value ?? '',
        domain: cookie.domain.trim(),
        path,
        secure: cookie.secure !== false,
        httpOnly: Boolean(cookie.httpOnly),
        sameSite: cookie.sameSite ?? 'lax',
        ...(typeof cookie.expirationDate === 'number' && cookie.expirationDate > 0 ? { expirationDate: cookie.expirationDate } : {}),
      });
      if (typeof targetSession.cookies.flushStore === 'function') await targetSession.cookies.flushStore().catch(() => undefined);
      return { ok: true };
    },
  );

  ipcMain.handle(
    'work-browser-cookies-delete',
    async (event, payload: { projectId?: unknown; domain?: string; name?: string; path?: string; secure?: boolean }) => {
      assertTrustedWindowSender(event);
      const id = assertProjectId(payload?.projectId);
      const targetSession = getConfiguredWorkBrowserSession(id);
      if (payload?.domain && payload?.name) {
        const cleanDomain = payload.domain.trim().replace(/^\.+/, '');
        const url = `${payload.secure !== false ? 'https' : 'http'}://${cleanDomain}${payload.path || '/'}`;
        await targetSession.cookies.remove(url, payload.name);
        // Try opposite scheme if cookie was stored under http/https differently.
        await targetSession.cookies
          .remove(`${payload.secure !== false ? 'http' : 'https'}://${cleanDomain}${payload.path || '/'}`, payload.name)
          .catch(() => undefined);
        if (typeof targetSession.cookies.flushStore === 'function') await targetSession.cookies.flushStore().catch(() => undefined);
        return { removed: 1 };
      }
      const all = await targetSession.cookies.get(payload?.domain ? { domain: payload.domain } : {});
      let removed = 0;
      for (const cookie of all) {
        if (payload?.name && cookie.name !== payload.name) continue;
        if (!cookie.domain) continue;
        const cleanDomain = cookie.domain.replace(/^\.+/, '');
        const url = `${cookie.secure ? 'https' : 'http'}://${cleanDomain}${cookie.path || '/'}`;
        try {
          await targetSession.cookies.remove(url, cookie.name);
          removed += 1;
        } catch {
          /* ignore individual cookie errors */
        }
      }
      if (removed > 0 && typeof targetSession.cookies.flushStore === 'function') await targetSession.cookies.flushStore().catch(() => undefined);
      return { removed };
    },
  );

  ipcMain.handle('work-browser-history-list', (event, payload: { projectId?: unknown; query?: string; limit?: number }) => {
    assertTrustedWindowSender(event);
    return listWorkBrowserHistory(assertProjectId(payload?.projectId), payload?.query, payload?.limit ?? 100);
  });

  ipcMain.handle('work-browser-audit-list', (event, payload: { projectId?: unknown; limit?: number }) => {
    assertTrustedWindowSender(event);
    return listWorkBrowserAuditEntries(assertProjectId(payload?.projectId), payload?.limit ?? 100);
  });

  ipcMain.handle('work-browser-audit-clear', (event, projectId: unknown) => {
    assertTrustedWindowSender(event);
    clearWorkBrowserAuditEntries(assertProjectId(projectId));
    return { ok: true };
  });

  ipcMain.handle('work-browser-import-detect', (event, projectId: unknown) => {
    assertTrustedWindowSender(event);
    const excludeProjectId = typeof projectId === 'string' ? projectId.trim() : undefined;
    return detectExternalBrowsers({ excludeProjectId });
  });

  ipcMain.handle(
    'work-browser-import-preview',
    async (
      event,
      payload: {
        browserId: Exclude<WorkBrowserImportSourceId, 'file'>;
        profileId: string;
        selection: BrowserImportSelection;
      },
    ) => {
      assertTrustedWindowSender(event);
      return previewExternalBrowserImport(payload.browserId, payload.profileId, payload.selection);
    },
  );

  ipcMain.handle(
    'work-browser-import-execute',
    async (
      event,
      payload: {
        projectId?: unknown;
        browserId: Exclude<WorkBrowserImportSourceId, 'file'>;
        profileId: string;
        selection: BrowserImportSelection;
      },
    ) => {
      assertTrustedWindowSender(event);
      return executeExternalBrowserImport(assertProjectId(payload?.projectId), payload.browserId, payload.profileId, payload.selection);
    },
  );

  ipcMain.handle('work-browser-import-pick-file', async (event) => {
    assertTrustedWindowSender(event);
    const result = await dialog.showOpenDialog({
      title: 'Select browser data file (cookies.json, cookies.txt, bookmarks.html, localStorage.json)',
      properties: ['openFile'],
      filters: [{ name: 'Browser Data', extensions: ['json', 'txt', 'html', 'htm'] }],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(
    'work-browser-import-file',
    async (event, payload: { projectId?: unknown; filePath: string; kind?: BrowserFileImportKind; domainFilter?: string[] }) => {
      assertTrustedWindowSender(event);
      if (typeof payload?.filePath !== 'string' || !payload.filePath.trim()) throw new Error('File path is required');
      return executeFileBrowserImport(assertProjectId(payload?.projectId), payload.filePath, payload.kind ?? 'auto', payload.domainFilter);
    },
  );

  ipcMain.handle('work-browser-bookmarks-consume-pending', (event, projectId: unknown) => {
    assertTrustedWindowSender(event);
    return consumePendingBookmarkImports(assertProjectId(projectId));
  });

  ipcMain.handle('work-browser-open-fda-settings', async (event) => {
    assertTrustedWindowSender(event);
    if (process.platform !== 'darwin') return { ok: false };
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
    return { ok: true };
  });

  ipcMain.handle('work-browser-open-devtools', (event, webContentsId: unknown) => {
    assertTrustedWindowSender(event);
    if (typeof webContentsId !== 'number') return { ok: false };
    const guest = webContents.fromId(webContentsId);
    if (!guest || guest.isDestroyed()) return { ok: false };
    if (!isWorkBrowserPartition(workBrowserContentsPartition(guest))) return { ok: false };
    if (guest.isDevToolsOpened()) guest.closeDevTools();
    else guest.openDevTools({ mode: 'detach' });
    return { ok: true, opened: guest.isDevToolsOpened() };
  });

  ipcMain.handle('work-browser-collab-status', (event, projectId: unknown) => {
    assertTrustedWindowSender(event);
    return getActiveWorkBrowserCollab(assertProjectId(projectId));
  });

  ipcMain.handle(
    'work-browser-collab-resolve',
    async (event, payload: { projectId?: unknown; collabId?: unknown; resolution?: 'resumed' | 'completed' | 'cancelled' }) => {
      assertTrustedWindowSender(event);
      const id = assertProjectId(payload?.projectId);
      const collabId = typeof payload?.collabId === 'string' ? payload.collabId.trim() : '';
      const resolution =
        payload?.resolution === 'resumed' || payload?.resolution === 'completed' || payload?.resolution === 'cancelled' ? payload.resolution : 'cancelled';
      if (!collabId) return { ok: false };
      return resolveWorkBrowserCollabFromUi(id, collabId, resolution);
    },
  );
  registerWorkBrowserAutofillIpcHandlers({ isProjectAutofillEnabled: isAutofillEnabledForProject });
}

function isAutofillEnabledForProject(projectId: string): boolean {
  return readWorkBrowserProfileConfig(projectId).autofillEnabled;
}

export function unregisterWorkBrowserIpcHandlers(): void {
  if (typeof ipcMain.removeHandler !== 'function') return;
  for (const channel of WORK_BROWSER_IPC_CHANNELS) {
    ipcMain.removeHandler(channel);
  }
  unregisterWorkBrowserAutofillIpcHandlers();
}
