import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendWorkBrowserAuditEntry,
  checkWorkBrowserAgentPolicy,
  clearWorkBrowserAuditEntries,
  clearWorkBrowserHistory,
  consumePendingBookmarkImports,
  consumePendingLocalStorageSeed,
  deleteWorkBrowserProfileFiles,
  listStoredWorkBrowserProfileIds,
  listWorkBrowserAuditEntries,
  listWorkBrowserHistory,
  mergeWorkBrowserHistory,
  readWorkBrowserProfileConfig,
  recordWorkBrowserHistory,
  sanitizeWorkBrowserProjectKey,
  savePendingBookmarkImport,
  savePendingLocalStorageSeeds,
  updateWorkBrowserProfileConfig,
} from '@/client/lilka/electron/work-browser-profile-store';
import { normalizeChromeCompatibleUserAgent, resolveEffectiveUserAgent } from '@/client/lilka/electron/work-browser-session';

describe('work-browser-profile-store', () => {
  let baseDir: string;

  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), 'lilka-wb-profile-test-'));
  });

  afterEach(() => {
    rmSync(baseDir, { recursive: true, force: true });
  });

  it('sanitizes project ids safely without path traversal', () => {
    const key = sanitizeWorkBrowserProjectKey('../../etc/passwd');
    expect(key).not.toContain('/');
    expect(key).not.toContain('..');
  });

  it('persists profile updates and enforces agent policy (paused + blocked domains)', () => {
    const projectId = 'proj-alpha';
    expect(readWorkBrowserProfileConfig(projectId, baseDir).userAgentMode).toBe('chrome_compatible');
    expect(checkWorkBrowserAgentPolicy(projectId, 'https://api.github.com', baseDir).allowed).toBe(true);

    const updated = updateWorkBrowserProfileConfig(
      projectId,
      {
        label: 'Client A',
        homeUrl: 'https://staging.client.com/dashboard',
        userAgentMode: 'custom',
        customUserAgent: 'CustomUA/1.0',
        blockedAgentDomains: ['https://vault.bank.com/login', '*.secret.corp'],
      },
      baseDir,
    );
    expect(updated.label).toBe('Client A');
    expect(updated.homeUrl).toBe('https://staging.client.com/dashboard');
    expect(updated.blockedAgentDomains).toEqual(['vault.bank.com', 'secret.corp']);

    const subBlocked = checkWorkBrowserAgentPolicy(projectId, 'https://api.secret.corp/v1', baseDir);
    expect(subBlocked.allowed).toBe(false);
    if (!subBlocked.allowed) expect(subBlocked.code).toBe('domain_blocked_by_policy');

    expect(checkWorkBrowserAgentPolicy(projectId, 'https://staging.client.com', baseDir).allowed).toBe(true);

    updateWorkBrowserProfileConfig(projectId, { agentAccessPaused: true }, baseDir);
    const paused = checkWorkBrowserAgentPolicy(projectId, 'https://staging.client.com', baseDir);
    expect(paused.allowed).toBe(false);
    if (!paused.allowed) expect(paused.code).toBe('agent_access_paused');

    expect(listStoredWorkBrowserProfileIds(baseDir).map((p) => p.projectId)).toContain(projectId);
  });

  it('records, merges, searches, and clears per-project history independently', () => {
    recordWorkBrowserHistory('proj-a', 'https://app.example.com/orders', 'Orders', baseDir);
    recordWorkBrowserHistory('proj-a', 'https://app.example.com/orders', 'Orders Updated', baseDir);
    const added = mergeWorkBrowserHistory(
      'proj-a',
      [
        { url: 'https://docs.example.com', title: 'Docs', visitCount: 5, lastVisitedAt: Date.now() - 1000 },
        { url: 'https://app.example.com/orders', title: 'Old', visitCount: 1, lastVisitedAt: 1000 },
      ],
      baseDir,
    );
    expect(added).toBe(1);
    expect(listWorkBrowserHistory('proj-a', 'docs', 10, baseDir)).toHaveLength(1);
    expect(listWorkBrowserHistory('proj-b', undefined, 10, baseDir)).toHaveLength(0);

    clearWorkBrowserHistory('proj-a', baseDir);
    expect(listWorkBrowserHistory('proj-a', undefined, 10, baseDir)).toHaveLength(0);
  });

  it('records audit entries newest-first and handles pending localStorage seeds once per origin', () => {
    appendWorkBrowserAuditEntry(
      'proj-audit',
      { command: 'get_cookies', category: 'cookies', domain: 'github.com', ok: true, summary: 'Read cookies (github.com)' },
      baseDir,
    );
    appendWorkBrowserAuditEntry(
      'proj-audit',
      { command: 'extract_auth_tokens', category: 'auth_tokens', domain: 'api.github.com', ok: true, summary: 'Extract auth/JWT tokens' },
      baseDir,
    );
    const entries = listWorkBrowserAuditEntries('proj-audit', 10, baseDir);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.command).toBe('extract_auth_tokens');

    clearWorkBrowserAuditEntries('proj-audit', baseDir);
    expect(listWorkBrowserAuditEntries('proj-audit', 10, baseDir)).toHaveLength(0);

    const saved = savePendingLocalStorageSeeds(
      'proj-audit',
      [{ origin: 'https://app.example.com/path', entries: { token: 'abc' }, importedAt: new Date().toISOString() }],
      baseDir,
    );
    expect(saved).toBe(1);
    expect(consumePendingLocalStorageSeed('proj-audit', 'https://app.example.com', baseDir)).toEqual({ token: 'abc' });
    expect(consumePendingLocalStorageSeed('proj-audit', 'https://app.example.com', baseDir)).toBeNull();

    const savedBookmarks = savePendingBookmarkImport(
      'proj-audit',
      [{ kind: 'bookmark', id: 'bm-1', title: 'Okta', url: 'https://okta.example.com/' }],
      'Dia (TW)',
      baseDir,
    );
    expect(savedBookmarks).toBe(1);
    const consumed = consumePendingBookmarkImports('proj-audit', baseDir);
    expect(consumed).toHaveLength(1);
    expect(consumed[0]?.folderTitle).toBe('Dia (TW)');
    expect(consumed[0]?.nodes).toHaveLength(1);
    expect(consumePendingBookmarkImports('proj-audit', baseDir)).toHaveLength(0);
  });

  it('deletes all persisted profile files for a project', () => {
    updateWorkBrowserProfileConfig('proj-del', { label: 'Temp' }, baseDir);
    recordWorkBrowserHistory('proj-del', 'https://example.com', 'Ex', baseDir);
    appendWorkBrowserAuditEntry('proj-del', { command: 'list_tabs', category: 'navigation', ok: true, summary: 'list_tabs' }, baseDir);
    deleteWorkBrowserProfileFiles('proj-del', baseDir);
    expect(listStoredWorkBrowserProfileIds(baseDir)).toHaveLength(0);
    expect(existsSync(join(baseDir, 'work-browser-profiles'))).toBe(true);
  });

  it('normalizes Electron user-agent to Chrome-compatible string', () => {
    const base =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Lilka/0.0.1 Chrome/146.0.0.0 Electron/41.3.0 Safari/537.36';
    const normalized = normalizeChromeCompatibleUserAgent(base);
    expect(normalized).not.toContain('Electron/');
    expect(normalized).not.toContain('Lilka/');
    expect(normalized).toContain('Chrome/146.0.0.0');
    expect(resolveEffectiveUserAgent(base, { userAgentMode: 'electron_default', customUserAgent: '' })).toBe(base);
    expect(resolveEffectiveUserAgent(base, { userAgentMode: 'custom', customUserAgent: 'MyAgent/2.0' })).toBe('MyAgent/2.0');
  });
});
