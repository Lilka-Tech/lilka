import type { WorkBrowserTabOptions } from './work-browser-driver.types';

const MAX_TAB_STATE_BYTES = 256 * 1024;

export type WorkBrowserSnapshotRefMeta = {
  ref: string;
  shortRef: string;
  backendNodeId?: number;
  frameId?: string;
  role: string;
  name: string;
};

export type WorkBrowserTabStateRecord = {
  projectId: string;
  tabId: string;
  alias?: string;
  group?: string;
  options: WorkBrowserTabOptions;
  snapshotGeneration?: string;
  lastSnapshotTree?: string;
  lastSnapshotUrl?: string;
  lastSnapshotRefs: Map<string, WorkBrowserSnapshotRefMeta>;
  shortRefToFull: Map<string, string>;
  scriptState: Record<string, unknown>;
  lastObservedUrl?: string;
  lastObservedConsoleTimestamp?: string;
  lastObservedNetworkTimestamp?: string;
  busy: boolean;
  lastUsedAt: number;
};

type PendingOpenTabWaiter = {
  resolve: (tabId: string) => void;
  timer: ReturnType<typeof setTimeout>;
};

const tabStateByKey = new Map<string, WorkBrowserTabStateRecord>();
const aliasIndexByProject = new Map<string, Map<string, string>>();
const pendingOpenWaiters = new Map<string, PendingOpenTabWaiter>();

function keyOf(projectId: string, tabId: string): string {
  return `${projectId}::${tabId}`;
}

export function ensureTabState(projectId: string, tabId: string): WorkBrowserTabStateRecord {
  const key = keyOf(projectId, tabId);
  let record = tabStateByKey.get(key);
  if (!record) {
    record = {
      projectId,
      tabId,
      options: {},
      lastSnapshotRefs: new Map(),
      shortRefToFull: new Map(),
      scriptState: {},
      busy: false,
      lastUsedAt: Date.now(),
    };
    tabStateByKey.set(key, record);
  }
  record.lastUsedAt = Date.now();
  return record;
}

export function getTabState(projectId: string, tabId: string): WorkBrowserTabStateRecord | null {
  return tabStateByKey.get(keyOf(projectId, tabId)) ?? null;
}

export function configureTabState(projectId: string, tabId: string, options: WorkBrowserTabOptions): WorkBrowserTabStateRecord {
  const record = ensureTabState(projectId, tabId);
  record.options = { ...record.options, ...options };
  if (options.group !== undefined) record.group = options.group.trim() || undefined;
  if (options.alias !== undefined) {
    const cleanAlias = options.alias.trim().toLowerCase();
    if (cleanAlias) {
      record.alias = cleanAlias;
      let projectAliases = aliasIndexByProject.get(projectId);
      if (!projectAliases) {
        projectAliases = new Map();
        aliasIndexByProject.set(projectId, projectAliases);
      }
      projectAliases.set(cleanAlias, tabId);
    }
  }
  return record;
}

export function resolveTabIdOrAlias(projectId: string, tabIdOrAlias?: string): string | undefined {
  if (!tabIdOrAlias?.trim()) return undefined;
  const trimmed = tabIdOrAlias.trim();
  const projectAliases = aliasIndexByProject.get(projectId);
  const mapped = projectAliases?.get(trimmed.toLowerCase());
  return mapped ?? trimmed;
}

export function listTabIdsInGroup(projectId: string, group: string): string[] {
  const clean = group.trim();
  if (!clean) return [];
  const matches: string[] = [];
  for (const record of tabStateByKey.values()) {
    if (record.projectId === projectId && record.group === clean) {
      matches.push(record.tabId);
    }
  }
  return matches;
}

export function deleteTabState(projectId: string, tabId: string): void {
  const key = keyOf(projectId, tabId);
  const existing = tabStateByKey.get(key);
  if (existing?.alias) {
    const projectAliases = aliasIndexByProject.get(projectId);
    if (projectAliases?.get(existing.alias) === tabId) {
      projectAliases.delete(existing.alias);
    }
  }
  tabStateByKey.delete(key);
  const waiter = pendingOpenWaiters.get(key);
  if (waiter) {
    clearTimeout(waiter.timer);
    pendingOpenWaiters.delete(key);
  }
}

export function recordTabSnapshot(
  projectId: string,
  tabId: string,
  snapshot: {
    generation: string;
    tree: string;
    url: string;
    refsMeta?: WorkBrowserSnapshotRefMeta[];
  },
): { previousTree?: string } {
  const record = ensureTabState(projectId, tabId);
  const previousTree = record.lastSnapshotTree;
  record.snapshotGeneration = snapshot.generation;
  record.lastSnapshotTree = snapshot.tree;
  record.lastSnapshotUrl = snapshot.url;
  record.lastSnapshotRefs.clear();
  record.shortRefToFull.clear();
  for (const meta of snapshot.refsMeta ?? []) {
    record.lastSnapshotRefs.set(meta.ref, meta);
    record.shortRefToFull.set(meta.shortRef, meta.ref);
  }
  return { previousTree };
}

export function resolveSnapshotRefForTab(
  projectId: string,
  tabId: string | undefined,
  ref: string,
): { resolvedRef: string; meta?: WorkBrowserSnapshotRefMeta } {
  const trimmed = ref.trim();
  if (!tabId) return { resolvedRef: trimmed };
  const record = getTabState(projectId, tabId);
  if (!record) return { resolvedRef: trimmed };
  if (/^e[1-9][0-9]*$/.test(trimmed)) {
    const full = record.shortRefToFull.get(trimmed);
    if (full) {
      return { resolvedRef: full, meta: record.lastSnapshotRefs.get(full) };
    }
  }
  return { resolvedRef: trimmed, meta: record.lastSnapshotRefs.get(trimmed) };
}

export function getTabScriptState(projectId: string, tabId: string): Record<string, unknown> {
  const record = ensureTabState(projectId, tabId);
  return { ...record.scriptState };
}

export function setTabScriptState(projectId: string, tabId: string, state: Record<string, unknown>): Record<string, unknown> {
  const serialized = JSON.stringify(state ?? {});
  if (Buffer.byteLength(serialized, 'utf8') > MAX_TAB_STATE_BYTES) {
    throw new Error(`Tab script state exceeds maximum size of ${MAX_TAB_STATE_BYTES} bytes`);
  }
  const parsed = JSON.parse(serialized) as Record<string, unknown>;
  const record = ensureTabState(projectId, tabId);
  record.scriptState = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  return { ...record.scriptState };
}

export function checkTabOriginAllowed(projectId: string, tabId: string | undefined, targetUrl?: string): { allowed: true } | { allowed: false; error: string } {
  if (!tabId || !targetUrl) return { allowed: true };
  const record = getTabState(projectId, tabId);
  const allowedOrigins = record?.options.allowedOrigins;
  if (!allowedOrigins || allowedOrigins.length === 0) return { allowed: true };
  if (targetUrl === 'about:blank') return { allowed: true };

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { allowed: false, error: `Invalid URL "${targetUrl}" for tab allowedOrigins policy` };
  }
  const host = parsed.hostname.toLowerCase();
  const origin = parsed.origin.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local');

  for (const rawRule of allowedOrigins) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.includes('://')) {
      try {
        if (new URL(rule).origin.toLowerCase() === origin) return { allowed: true };
      } catch {
        continue;
      }
      continue;
    }
    if (rule.startsWith('*.')) {
      if (isLoopback) continue;
      const suffix = rule.slice(2);
      if (host === suffix || host.endsWith(`.${suffix}`)) return { allowed: true };
      continue;
    }
    if (host === rule) return { allowed: true };
  }

  return {
    allowed: false,
    error: `Navigation to "${parsed.origin}" is blocked by tab allowedOrigins policy`,
  };
}

export function isTabReadOnly(projectId: string, tabId: string | undefined): boolean {
  if (!tabId) return false;
  return getTabState(projectId, tabId)?.options.readOnly === true;
}

export function waitForTabRegistration(projectId: string, tabId: string, timeoutMs = 4000): Promise<boolean> {
  const key = keyOf(projectId, tabId);
  const existing = pendingOpenWaiters.get(key);
  if (existing) {
    clearTimeout(existing.timer);
    pendingOpenWaiters.delete(key);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingOpenWaiters.delete(key);
      resolve(false);
    }, timeoutMs);
    pendingOpenWaiters.set(key, {
      resolve: () => {
        clearTimeout(timer);
        pendingOpenWaiters.delete(key);
        resolve(true);
      },
      timer,
    });
  });
}

export function notifyTabRegistered(projectId: string, tabId: string): void {
  const key = keyOf(projectId, tabId);
  const waiter = pendingOpenWaiters.get(key);
  if (waiter) {
    waiter.resolve(tabId);
  }
}

export function clearProjectTabStates(projectId: string): void {
  for (const [key, record] of tabStateByKey.entries()) {
    if (record.projectId === projectId) {
      tabStateByKey.delete(key);
    }
  }
  aliasIndexByProject.delete(projectId);
}
