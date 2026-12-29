import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { WorkBrowserTreeNode } from '../features/projects/views/browser/workBrowserFavoritesStorage';
import type {
  WorkBrowserAuditCategory,
  WorkBrowserAuditEntry,
  WorkBrowserHistoryEntry,
  WorkBrowserLastImportSummary,
  WorkBrowserProfileConfig,
  WorkBrowserProfilePatch,
} from '../features/projects/views/browser/workBrowserProfile.types';
import { resolveDesktopDataDirectory } from './desktop-data-directory';

const MAX_HISTORY_ENTRIES = 2000;
const MAX_AUDIT_ENTRIES = 500;
const MAX_PENDING_LOCAL_STORAGE_ORIGINS = 250;
const MAX_LOCAL_STORAGE_BYTES_PER_ORIGIN = 1024 * 1024;

export type PendingLocalStorageOriginSeed = {
  origin: string;
  entries: Record<string, string>;
  importedAt: string;
};

export type PendingBookmarkImportSeed = {
  folderTitle?: string;
  nodes: WorkBrowserTreeNode[];
  replace?: boolean;
  importedAt: string;
};

function defaultProfilesRoot(baseDir?: string): string {
  return join(baseDir ?? resolveDesktopDataDirectory(), 'work-browser-profiles');
}

export function sanitizeWorkBrowserProjectKey(projectId: string): string {
  const trimmed = projectId.trim();
  if (!trimmed) throw new Error('Invalid projectId for Work Browser profile');
  const encoded = Buffer.from(trimmed, 'utf8').toString('base64url');
  const readable = trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `${readable}__${encoded.slice(0, 32)}`;
}

function profileFilePath(projectId: string, baseDir?: string): string {
  return join(defaultProfilesRoot(baseDir), `${sanitizeWorkBrowserProjectKey(projectId)}.profile.json`);
}

function historyFilePath(projectId: string, baseDir?: string): string {
  return join(defaultProfilesRoot(baseDir), `${sanitizeWorkBrowserProjectKey(projectId)}.history.json`);
}

function auditFilePath(projectId: string, baseDir?: string): string {
  return join(defaultProfilesRoot(baseDir), `${sanitizeWorkBrowserProjectKey(projectId)}.audit.json`);
}

function pendingStorageFilePath(projectId: string, baseDir?: string): string {
  return join(defaultProfilesRoot(baseDir), `${sanitizeWorkBrowserProjectKey(projectId)}.pending-ls.json`);
}

function pendingBookmarksFilePath(projectId: string, baseDir?: string): string {
  return join(defaultProfilesRoot(baseDir), `${sanitizeWorkBrowserProjectKey(projectId)}.pending-bookmarks.json`);
}

function writeAtomicJson(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tempPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tempPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function defaultWorkBrowserProfileConfig(projectId: string): WorkBrowserProfileConfig {
  return {
    projectId: projectId.trim(),
    label: '',
    userAgentMode: 'chrome_compatible',
    customUserAgent: '',
    defaultHeaders: {},
    agentAccessPaused: false,
    blockedAgentDomains: [],
    autofillEnabled: true,
    lastImport: null,
    updatedAt: new Date(0).toISOString(),
  };
}

function sanitizeHeaders(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const cleanKey = key.trim();
    if (!cleanKey || cleanKey.length > 128 || /[\r\n:]/.test(cleanKey)) continue;
    if (typeof value !== 'string' || value.length > 4096 || /[\r\n]/.test(value)) continue;
    result[cleanKey] = value;
  }
  return result;
}

export function normalizeDomainRule(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  let host = trimmed;
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  host = host
    .replace(/^\*\.?/, '')
    .replace(/^\.+/, '')
    .replace(/\/.*$/, '');
  if (!host || host.length > 255 || /\s/.test(host)) return null;
  return host;
}

function sanitizeBlockedDomains(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const normalized = normalizeDomainRule(item);
    if (normalized) unique.add(normalized);
  }
  return [...unique];
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function readWorkBrowserProfileConfig(projectId: string, baseDir?: string): WorkBrowserProfileConfig {
  const fallback = defaultWorkBrowserProfileConfig(projectId);
  const raw = readJsonSafe<Partial<WorkBrowserProfileConfig>>(profileFilePath(projectId, baseDir), {});
  const userAgentMode =
    raw.userAgentMode === 'electron_default' || raw.userAgentMode === 'custom' || raw.userAgentMode === 'chrome_compatible'
      ? raw.userAgentMode
      : 'chrome_compatible';
  return {
    projectId: projectId.trim(),
    label: typeof raw.label === 'string' ? raw.label.trim().slice(0, 80) : '',
    userAgentMode,
    customUserAgent: typeof raw.customUserAgent === 'string' ? raw.customUserAgent.trim().slice(0, 512) : '',
    defaultHeaders: sanitizeHeaders(raw.defaultHeaders),
    agentAccessPaused: raw.agentAccessPaused === true,
    blockedAgentDomains: sanitizeBlockedDomains(raw.blockedAgentDomains),
    autofillEnabled: raw.autofillEnabled !== false,
    lastImport: raw.lastImport && typeof raw.lastImport === 'object' ? (raw.lastImport as WorkBrowserLastImportSummary) : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
  };
}

export function updateWorkBrowserProfileConfig(projectId: string, patch: WorkBrowserProfilePatch, baseDir?: string): WorkBrowserProfileConfig {
  const current = readWorkBrowserProfileConfig(projectId, baseDir);
  const next: WorkBrowserProfileConfig = {
    ...current,
    ...(patch.label !== undefined ? { label: patch.label.trim().slice(0, 80) } : {}),
    ...(patch.userAgentMode !== undefined ? { userAgentMode: patch.userAgentMode } : {}),
    ...(patch.customUserAgent !== undefined ? { customUserAgent: patch.customUserAgent.trim().slice(0, 512) } : {}),
    ...(patch.defaultHeaders !== undefined ? { defaultHeaders: sanitizeHeaders(patch.defaultHeaders) } : {}),
    ...(patch.agentAccessPaused !== undefined ? { agentAccessPaused: Boolean(patch.agentAccessPaused) } : {}),
    ...(patch.blockedAgentDomains !== undefined ? { blockedAgentDomains: sanitizeBlockedDomains(patch.blockedAgentDomains) } : {}),
    ...(patch.autofillEnabled !== undefined ? { autofillEnabled: Boolean(patch.autofillEnabled) } : {}),
    updatedAt: new Date().toISOString(),
  };
  writeAtomicJson(profileFilePath(projectId, baseDir), next);
  return next;
}

export function recordWorkBrowserProfileLastImport(projectId: string, summary: WorkBrowserLastImportSummary, baseDir?: string): WorkBrowserProfileConfig {
  const current = readWorkBrowserProfileConfig(projectId, baseDir);
  const next: WorkBrowserProfileConfig = {
    ...current,
    lastImport: summary,
    updatedAt: new Date().toISOString(),
  };
  writeAtomicJson(profileFilePath(projectId, baseDir), next);
  return next;
}

export function extractDomainFromInput(urlOrDomain: string | undefined): string | null {
  if (!urlOrDomain) return null;
  const trimmed = urlOrDomain.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.includes('://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  return trimmed.replace(/^\.+/, '').replace(/:\d+$/, '').split('/')[0] || null;
}

export function matchesDomainRule(targetHost: string, ruleHost: string): boolean {
  const host = targetHost.toLowerCase().replace(/^\.+/, '');
  const rule = ruleHost.toLowerCase().replace(/^\.+/, '');
  return host === rule || host.endsWith(`.${rule}`);
}

export function checkWorkBrowserAgentPolicy(
  projectId: string,
  targetUrlOrDomain?: string,
  baseDir?: string,
): { allowed: true } | { allowed: false; code: 'agent_access_paused' | 'domain_blocked_by_policy'; error: string } {
  const config = readWorkBrowserProfileConfig(projectId, baseDir);
  if (config.agentAccessPaused) {
    return {
      allowed: false,
      code: 'agent_access_paused',
      error: 'Work Browser agent access is currently paused for this project profile.',
    };
  }
  if (targetUrlOrDomain && config.blockedAgentDomains.length > 0) {
    const host = extractDomainFromInput(targetUrlOrDomain);
    if (host && config.blockedAgentDomains.some((rule) => matchesDomainRule(host, rule))) {
      return {
        allowed: false,
        code: 'domain_blocked_by_policy',
        error: `Domain "${host}" is blocked for agent access in this project browser profile.`,
      };
    }
  }
  return { allowed: true };
}

export function listWorkBrowserHistory(projectId: string, query?: string, limit = 100, baseDir?: string): WorkBrowserHistoryEntry[] {
  const entries = readJsonSafe<WorkBrowserHistoryEntry[]>(historyFilePath(projectId, baseDir), []);
  const normalizedQuery = query?.trim().toLowerCase() ?? '';
  const filtered = normalizedQuery
    ? entries.filter((entry) => entry.url.toLowerCase().includes(normalizedQuery) || entry.title.toLowerCase().includes(normalizedQuery))
    : entries;
  return filtered.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt || b.visitCount - a.visitCount).slice(0, Math.max(1, Math.min(limit, MAX_HISTORY_ENTRIES)));
}

export function recordWorkBrowserHistory(projectId: string, url: string, title?: string, baseDir?: string): void {
  const normalized = sanitizeHttpUrl(url);
  if (!normalized) return;
  const now = Date.now();
  const entries = readJsonSafe<WorkBrowserHistoryEntry[]>(historyFilePath(projectId, baseDir), []);
  const index = entries.findIndex((entry) => entry.url === normalized);
  if (index >= 0) {
    const existing = entries[index];
    entries[index] = {
      url: normalized,
      title: title?.trim() || existing.title || normalized,
      visitCount: existing.visitCount + 1,
      lastVisitedAt: now,
    };
  } else {
    entries.push({
      url: normalized,
      title: title?.trim() || normalized,
      visitCount: 1,
      lastVisitedAt: now,
    });
  }
  entries.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
  writeAtomicJson(historyFilePath(projectId, baseDir), entries.slice(0, MAX_HISTORY_ENTRIES));
}

export function mergeWorkBrowserHistory(projectId: string, imported: WorkBrowserHistoryEntry[], baseDir?: string): number {
  if (imported.length === 0) return 0;
  const existing = readJsonSafe<WorkBrowserHistoryEntry[]>(historyFilePath(projectId, baseDir), []);
  const byUrl = new Map<string, WorkBrowserHistoryEntry>();
  for (const entry of existing) byUrl.set(entry.url, entry);

  let added = 0;
  for (const raw of imported) {
    const normalized = sanitizeHttpUrl(raw.url);
    if (!normalized) continue;
    const prev = byUrl.get(normalized);
    if (prev) {
      byUrl.set(normalized, {
        url: normalized,
        title: prev.title !== normalized ? prev.title : raw.title?.trim() || normalized,
        visitCount: Math.max(prev.visitCount, raw.visitCount || 1),
        lastVisitedAt: Math.max(prev.lastVisitedAt, raw.lastVisitedAt || Date.now()),
      });
    } else {
      byUrl.set(normalized, {
        url: normalized,
        title: raw.title?.trim() || normalized,
        visitCount: Math.max(1, raw.visitCount || 1),
        lastVisitedAt: raw.lastVisitedAt || Date.now(),
      });
      added += 1;
    }
  }
  const merged = [...byUrl.values()].sort((a, b) => b.lastVisitedAt - a.lastVisitedAt).slice(0, MAX_HISTORY_ENTRIES);
  writeAtomicJson(historyFilePath(projectId, baseDir), merged);
  return added;
}

export function clearWorkBrowserHistory(projectId: string, baseDir?: string): void {
  const path = historyFilePath(projectId, baseDir);
  if (existsSync(path)) rmSync(path, { force: true });
}

export function listWorkBrowserAuditEntries(projectId: string, limit = 100, baseDir?: string): WorkBrowserAuditEntry[] {
  const entries = readJsonSafe<WorkBrowserAuditEntry[]>(auditFilePath(projectId, baseDir), []);
  return entries.slice(0, Math.max(1, Math.min(limit, MAX_AUDIT_ENTRIES)));
}

export function appendWorkBrowserAuditEntry(
  projectId: string,
  entry: Omit<WorkBrowserAuditEntry, 'id' | 'timestamp'> & { category: WorkBrowserAuditCategory },
  baseDir?: string,
): WorkBrowserAuditEntry {
  const record: WorkBrowserAuditEntry = {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    command: entry.command,
    category: entry.category,
    ...(entry.tabId ? { tabId: entry.tabId } : {}),
    ...(entry.domain ? { domain: entry.domain } : {}),
    ok: entry.ok,
    ...(entry.code ? { code: entry.code } : {}),
    summary: entry.summary.slice(0, 240),
  };
  const existing = readJsonSafe<WorkBrowserAuditEntry[]>(auditFilePath(projectId, baseDir), []);
  const next = [record, ...existing].slice(0, MAX_AUDIT_ENTRIES);
  writeAtomicJson(auditFilePath(projectId, baseDir), next);
  return record;
}

export function clearWorkBrowserAuditEntries(projectId: string, baseDir?: string): void {
  const path = auditFilePath(projectId, baseDir);
  if (existsSync(path)) rmSync(path, { force: true });
}

export function readPendingLocalStorageSeeds(projectId: string, baseDir?: string): PendingLocalStorageOriginSeed[] {
  return readJsonSafe<PendingLocalStorageOriginSeed[]>(pendingStorageFilePath(projectId, baseDir), []);
}

export function savePendingLocalStorageSeeds(projectId: string, seeds: PendingLocalStorageOriginSeed[], baseDir?: string): number {
  const existing = readPendingLocalStorageSeeds(projectId, baseDir);
  const byOrigin = new Map<string, PendingLocalStorageOriginSeed>();
  for (const seed of existing) byOrigin.set(seed.origin, seed);

  let savedOrigins = 0;
  for (const seed of seeds) {
    let normalizedOrigin: string;
    try {
      const parsed = new URL(seed.origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      normalizedOrigin = parsed.origin;
    } catch {
      continue;
    }
    const cleanEntries: Record<string, string> = {};
    let totalBytes = 0;
    for (const [key, value] of Object.entries(seed.entries)) {
      if (typeof key !== 'string' || typeof value !== 'string') continue;
      const entryBytes = Buffer.byteLength(key, 'utf8') + Buffer.byteLength(value, 'utf8');
      if (totalBytes + entryBytes > MAX_LOCAL_STORAGE_BYTES_PER_ORIGIN) break;
      cleanEntries[key] = value;
      totalBytes += entryBytes;
    }
    if (Object.keys(cleanEntries).length === 0) continue;
    const prev = byOrigin.get(normalizedOrigin);
    byOrigin.set(normalizedOrigin, {
      origin: normalizedOrigin,
      entries: { ...(prev?.entries ?? {}), ...cleanEntries },
      importedAt: seed.importedAt || new Date().toISOString(),
    });
    savedOrigins += 1;
    if (byOrigin.size >= MAX_PENDING_LOCAL_STORAGE_ORIGINS) break;
  }
  writeAtomicJson(pendingStorageFilePath(projectId, baseDir), [...byOrigin.values()]);
  return savedOrigins;
}

export function consumePendingLocalStorageSeed(projectId: string, origin: string, baseDir?: string): Record<string, string> | null {
  const seeds = readPendingLocalStorageSeeds(projectId, baseDir);
  const match = seeds.find((seed) => seed.origin === origin);
  if (!match) return null;
  const remaining = seeds.filter((seed) => seed.origin !== origin);
  if (remaining.length === 0) {
    const path = pendingStorageFilePath(projectId, baseDir);
    if (existsSync(path)) rmSync(path, { force: true });
  } else {
    writeAtomicJson(pendingStorageFilePath(projectId, baseDir), remaining);
  }
  return match.entries;
}

export function clearPendingLocalStorageSeeds(projectId: string, baseDir?: string): void {
  const path = pendingStorageFilePath(projectId, baseDir);
  if (existsSync(path)) rmSync(path, { force: true });
}

export function readPendingBookmarkImports(projectId: string, baseDir?: string): PendingBookmarkImportSeed[] {
  const raw = readJsonSafe<PendingBookmarkImportSeed[]>(pendingBookmarksFilePath(projectId, baseDir), []);
  return Array.isArray(raw) ? raw.filter((item) => item && Array.isArray(item.nodes) && item.nodes.length > 0) : [];
}

export function savePendingBookmarkImport(
  projectId: string,
  nodes: WorkBrowserTreeNode[],
  folderTitle?: string,
  baseDir?: string,
  options?: { replace?: boolean },
): number {
  if (!Array.isArray(nodes) || nodes.length === 0) return 0;
  const existing = options?.replace ? [] : readPendingBookmarkImports(projectId, baseDir);
  const next: PendingBookmarkImportSeed[] = [
    ...existing,
    {
      ...(folderTitle?.trim() ? { folderTitle: folderTitle.trim() } : {}),
      ...(options?.replace ? { replace: true } : {}),
      nodes,
      importedAt: new Date().toISOString(),
    },
  ];
  writeAtomicJson(pendingBookmarksFilePath(projectId, baseDir), next);
  return nodes.length;
}

export function consumePendingBookmarkImports(projectId: string, baseDir?: string): PendingBookmarkImportSeed[] {
  const pending = readPendingBookmarkImports(projectId, baseDir);
  if (pending.length === 0) return [];
  const path = pendingBookmarksFilePath(projectId, baseDir);
  if (existsSync(path)) rmSync(path, { force: true });
  return pending;
}

export function clearPendingBookmarkImports(projectId: string, baseDir?: string): void {
  const path = pendingBookmarksFilePath(projectId, baseDir);
  if (existsSync(path)) rmSync(path, { force: true });
}

export function listStoredWorkBrowserProfileIds(baseDir?: string): Array<{ projectId: string; label: string; updatedAt: string }> {
  const root = defaultProfilesRoot(baseDir);
  if (!existsSync(root)) return [];
  const results: Array<{ projectId: string; label: string; updatedAt: string }> = [];
  for (const name of readdirSync(root)) {
    if (!name.endsWith('.profile.json')) continue;
    const parsed = readJsonSafe<Partial<WorkBrowserProfileConfig>>(join(root, name), {});
    if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      results.push({
        projectId: parsed.projectId.trim(),
        label: typeof parsed.label === 'string' ? parsed.label : '',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      });
    }
  }
  return results;
}

export function deleteWorkBrowserProfileFiles(projectId: string, baseDir?: string): void {
  for (const path of [
    profileFilePath(projectId, baseDir),
    historyFilePath(projectId, baseDir),
    auditFilePath(projectId, baseDir),
    pendingStorageFilePath(projectId, baseDir),
    pendingBookmarksFilePath(projectId, baseDir),
  ]) {
    if (existsSync(path)) rmSync(path, { force: true });
  }
}

export function measureDirectoryBytes(directoryPath: string | null | undefined): number {
  if (!directoryPath || !existsSync(directoryPath)) return 0;
  let total = 0;
  const stack = [directoryPath];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    try {
      const entries = readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = join(current, entry.name);
        try {
          if (entry.isDirectory()) stack.push(fullPath);
          else if (entry.isFile()) total += statSync(fullPath).size;
        } catch {
          /* skip inaccessible files */
        }
      }
    } catch {
      /* skip inaccessible directories */
    }
  }
  return total;
}
