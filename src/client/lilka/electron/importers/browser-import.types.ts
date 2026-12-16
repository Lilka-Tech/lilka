import type { WorkBrowserTreeNode } from '../../features/projects/views/browser/workBrowserFavoritesStorage';
import type { WorkBrowserHistoryEntry } from '../../features/projects/views/browser/workBrowserProfile.types';

export type ExtractedCookie = {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
  expirationDate?: number;
};

export type ExtractedLocalStorageOrigin = {
  origin: string;
  entries: Record<string, string>;
};

export type ExtractedBrowserData = {
  cookies: ExtractedCookie[];
  bookmarks: WorkBrowserTreeNode[];
  history: WorkBrowserHistoryEntry[];
  localStorage: ExtractedLocalStorageOrigin[];
  warnings: string[];
  accessStatus: 'ready' | 'needs_full_disk_access' | 'keychain_denied' | 'error';
};

export function emptyExtractedData(accessStatus: ExtractedBrowserData['accessStatus'] = 'ready', warnings: string[] = []): ExtractedBrowserData {
  return {
    cookies: [],
    bookmarks: [],
    history: [],
    localStorage: [],
    warnings,
    accessStatus,
  };
}

export function countBookmarkLeaves(nodes: WorkBrowserTreeNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === 'bookmark') count += 1;
    else count += countBookmarkLeaves(node.children);
  }
  return count;
}
