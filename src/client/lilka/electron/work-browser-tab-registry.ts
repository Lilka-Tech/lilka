import type { WebContents } from 'electron';
import { extractWorkBrowserProjectId, isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import { workBrowserContentsPartition } from './work-browser-session';
import { deleteTabState, notifyTabRegistered, resolveTabIdOrAlias } from './work-browser-tab-state';

export type RegisteredWorkBrowserTab = {
  projectId: string;
  tabId: string;
  webContentsId: number;
  url: string;
  title: string;
  active: boolean;
  updatedAt: number;
};

const tabsByProject = new Map<string, Map<string, RegisteredWorkBrowserTab>>();

function projectMap(projectId: string): Map<string, RegisteredWorkBrowserTab> {
  let map = tabsByProject.get(projectId);
  if (!map) {
    map = new Map();
    tabsByProject.set(projectId, map);
  }
  return map;
}

export function registerWorkBrowserTab(entry: Omit<RegisteredWorkBrowserTab, 'updatedAt'>): void {
  const map = projectMap(entry.projectId);
  if (entry.active) {
    for (const existing of map.values()) {
      if (existing.tabId !== entry.tabId) existing.active = false;
    }
  }
  map.set(entry.tabId, { ...entry, active: entry.active, updatedAt: Date.now() });
  notifyTabRegistered(entry.projectId, entry.tabId);
}

export function unregisterWorkBrowserTab(projectId: string, tabId: string): void {
  projectMap(projectId).delete(tabId);
  deleteTabState(projectId, tabId);
}

export function updateWorkBrowserTabMeta(
  projectId: string,
  tabId: string,
  patch: Partial<Pick<RegisteredWorkBrowserTab, 'url' | 'title' | 'active' | 'webContentsId'>>,
): void {
  const current = projectMap(projectId).get(tabId);
  if (!current) return;
  if (patch.active) {
    for (const tab of projectMap(projectId).values()) {
      tab.active = tab.tabId === tabId;
    }
  }
  projectMap(projectId).set(tabId, { ...current, ...patch, updatedAt: Date.now() });
}

export function listWorkBrowserTabs(projectId: string): RegisteredWorkBrowserTab[] {
  return [...projectMap(projectId).values()].sort((a, b) => a.tabId.localeCompare(b.tabId));
}

export function findWorkBrowserTab(projectId: string, tabIdOrAlias?: string): RegisteredWorkBrowserTab | null {
  const tabs = listWorkBrowserTabs(projectId);
  if (tabs.length === 0) return null;
  if (tabIdOrAlias) {
    const resolvedId = resolveTabIdOrAlias(projectId, tabIdOrAlias);
    return tabs.find((tab) => tab.tabId === resolvedId) ?? null;
  }
  return tabs.find((tab) => tab.active) ?? tabs[0] ?? null;
}

export function resolveWorkBrowserWebContents(projectId: string, tabIdOrAlias?: string): WebContents | null {
  const chosen = findWorkBrowserTab(projectId, tabIdOrAlias);
  if (!chosen) return null;
  const { webContents } = require('electron') as typeof import('electron');
  const wc = webContents.fromId(chosen.webContentsId);
  if (!wc || wc.isDestroyed()) return null;
  const partition = workBrowserContentsPartition(wc);
  if (!isWorkBrowserPartition(partition)) return null;
  const embeddedProjectId = extractWorkBrowserProjectId(partition);
  if (embeddedProjectId !== projectId) return null;
  return wc;
}
