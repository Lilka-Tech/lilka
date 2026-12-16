import { normalizeWorkBrowserUrl } from './normalizeWorkBrowserUrl';
import { readWorkBrowserHomeUrl, readWorkBrowserLastUrl, writeWorkBrowserLastUrl } from './workBrowserFavoritesStorage';

const TABS_STORAGE_PREFIX = 'lilka:work-browser-tabs:project:';

export type WorkBrowserTab = {
  id: string;
  url: string;
  title: string;
  /** Resolved favicon URL from the guest page (optional, persisted when known). */
  faviconUrl?: string;
};

export type WorkBrowserTabsSnapshot = {
  tabs: WorkBrowserTab[];
  activeTabId: string | null;
};

function newTabId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `browser-tab-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function emptySnapshot(): WorkBrowserTabsSnapshot {
  return { tabs: [], activeTabId: null };
}

export function getWorkBrowserTabsStorageKey(projectId: string): string {
  return `${TABS_STORAGE_PREFIX}${projectId}`;
}

function sanitizeTab(raw: unknown): WorkBrowserTab | null {
  if (!raw || typeof raw !== 'object') return null;
  const tab = raw as Partial<WorkBrowserTab>;
  if (typeof tab.id !== 'string' || typeof tab.title !== 'string' || typeof tab.url !== 'string') return null;
  const url = normalizeWorkBrowserUrl(tab.url);
  if (!url) return null;
  const title = tab.title.trim() || url;
  const faviconUrl = typeof tab.faviconUrl === 'string' && tab.faviconUrl.trim() ? tab.faviconUrl.trim() : undefined;
  return faviconUrl ? { id: tab.id, url, title, faviconUrl } : { id: tab.id, url, title };
}

export function parseWorkBrowserTabs(raw: string | null): WorkBrowserTabsSnapshot {
  try {
    if (!raw) return emptySnapshot();
    const parsed = JSON.parse(raw) as Partial<WorkBrowserTabsSnapshot>;
    const tabs = Array.isArray(parsed.tabs) ? parsed.tabs.map((tab) => sanitizeTab(tab)).filter((tab): tab is WorkBrowserTab => tab !== null) : [];
    const activeTabId =
      typeof parsed.activeTabId === 'string' && tabs.some((tab) => tab.id === parsed.activeTabId) ? parsed.activeTabId : (tabs[0]?.id ?? null);
    return { tabs, activeTabId };
  } catch {
    return emptySnapshot();
  }
}

export function readWorkBrowserTabs(projectId: string): WorkBrowserTabsSnapshot {
  try {
    return parseWorkBrowserTabs(localStorage.getItem(getWorkBrowserTabsStorageKey(projectId)));
  } catch {
    return emptySnapshot();
  }
}

export function writeWorkBrowserTabs(projectId: string, snapshot: WorkBrowserTabsSnapshot): void {
  try {
    localStorage.setItem(getWorkBrowserTabsStorageKey(projectId), JSON.stringify(snapshot));
    const active = snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId) ?? snapshot.tabs[0];
    if (active) writeWorkBrowserLastUrl(projectId, active.url);
  } catch {
    /* ignore */
  }
}

export function createDefaultWorkBrowserTabs(projectId: string, fallbackUrl: string): WorkBrowserTabsSnapshot {
  const normalized =
    normalizeWorkBrowserUrl(readWorkBrowserHomeUrl(projectId) ?? '') ??
    normalizeWorkBrowserUrl(readWorkBrowserLastUrl(projectId) ?? '') ??
    normalizeWorkBrowserUrl(fallbackUrl);
  if (!normalized) return emptySnapshot();
  const tab: WorkBrowserTab = { id: newTabId(), url: normalized, title: normalized };
  return { tabs: [tab], activeTabId: tab.id };
}

export function createWorkBrowserTab(url: string, title?: string, explicitId?: string): WorkBrowserTab | null {
  const normalized = normalizeWorkBrowserUrl(url);
  if (!normalized) return null;
  const trimmedTitle = title?.trim();
  const cleanId = explicitId?.trim();
  return {
    id: cleanId && cleanId.length > 0 ? cleanId : newTabId(),
    url: normalized,
    title: trimmedTitle && trimmedTitle.length > 0 ? trimmedTitle : normalized,
  };
}
