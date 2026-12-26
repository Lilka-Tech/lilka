import { normalizeWorkBrowserUrl } from './normalizeWorkBrowserUrl';

const STORAGE_PREFIX = 'lilka:work-browser:project:';

const favoritesListeners = new Map<string, Set<(snapshot: WorkBrowserFavoritesSnapshot) => void>>();
const pendingBookmarksSyncInFlight = new Set<string>();

export async function hydratePendingWorkBrowserBookmarks(projectId: string): Promise<number> {
  if (!projectId || typeof window === 'undefined') return 0;
  const consume = window.electronAPI?.workBrowserProfile?.consumePendingBookmarks;
  if (typeof consume !== 'function') return 0;
  if (pendingBookmarksSyncInFlight.has(projectId)) return 0;
  pendingBookmarksSyncInFlight.add(projectId);
  try {
    const batches = await consume(projectId);
    if (!Array.isArray(batches) || batches.length === 0) return 0;
    let totalAdded = 0;
    for (const batch of batches) {
      if (!batch || !Array.isArray(batch.nodes) || batch.nodes.length === 0) continue;
      if (batch.replace) {
        totalAdded += replaceWorkBrowserBookmarkTree(projectId, batch.nodes);
      } else {
        totalAdded += importWorkBrowserBookmarkTree(projectId, batch.nodes, batch.folderTitle);
      }
    }
    return totalAdded;
  } catch {
    return 0;
  } finally {
    pendingBookmarksSyncInFlight.delete(projectId);
  }
}

export function subscribeWorkBrowserFavorites(projectId: string, listener: (snapshot: WorkBrowserFavoritesSnapshot) => void): () => void {
  let set = favoritesListeners.get(projectId);
  if (!set) {
    set = new Set();
    favoritesListeners.set(projectId, set);
  }
  set.add(listener);
  void hydratePendingWorkBrowserBookmarks(projectId);

  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      set.delete(listener);
      if (set.size === 0) favoritesListeners.delete(projectId);
    };
  }

  const storageKey = getWorkBrowserFavoritesStorageKey(projectId);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) {
      listener(readWorkBrowserFavorites(projectId));
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    set.delete(listener);
    if (set.size === 0) favoritesListeners.delete(projectId);
    window.removeEventListener('storage', onStorage);
  };
}

export type WorkBrowserBookmarkNode = {
  kind: 'bookmark';
  id: string;
  title: string;
  url: string;
};

export type WorkBrowserFolderNode = {
  kind: 'folder';
  id: string;
  title: string;
  children: WorkBrowserTreeNode[];
};

export type WorkBrowserTreeNode = WorkBrowserBookmarkNode | WorkBrowserFolderNode;

export type WorkBrowserFavoritesSnapshot = {
  roots: WorkBrowserTreeNode[];
  lastUrl: string | null;
  /** Default URL for new browser tabs in this project. */
  homeUrl: string | null;
};

export function getWorkBrowserFavoritesStorageKey(projectId: string): string {
  return `${STORAGE_PREFIX}${projectId}`;
}

export function isWorkBrowserFolderNode(node: WorkBrowserTreeNode): node is WorkBrowserFolderNode {
  return node.kind === 'folder';
}

export function isWorkBrowserBookmarkNode(node: WorkBrowserTreeNode): node is WorkBrowserBookmarkNode {
  return node.kind === 'bookmark';
}

function newWorkBrowserNodeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `work-browser-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function emptySnapshot(): WorkBrowserFavoritesSnapshot {
  return { roots: [], lastUrl: null, homeUrl: null };
}

function sanitizeTitle(title: string): string {
  return title.trim();
}

function sanitizeBookmarkNode(raw: unknown): WorkBrowserBookmarkNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const node = raw as Partial<WorkBrowserBookmarkNode>;
  if (node.kind !== 'bookmark' || typeof node.id !== 'string' || typeof node.title !== 'string' || typeof node.url !== 'string') {
    return null;
  }
  const url = normalizeWorkBrowserUrl(node.url);
  if (!url) return null;
  const title = sanitizeTitle(node.title);
  if (!title) return null;
  return { kind: 'bookmark', id: node.id, title, url };
}

function sanitizeFolderNode(raw: unknown): WorkBrowserFolderNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const node = raw as Partial<WorkBrowserFolderNode>;
  if (node.kind !== 'folder' || typeof node.id !== 'string' || typeof node.title !== 'string') return null;
  const title = sanitizeTitle(node.title);
  if (!title) return null;
  const children = Array.isArray(node.children)
    ? node.children.map((child) => sanitizeTreeNode(child)).filter((child): child is WorkBrowserTreeNode => child !== null)
    : [];
  return { kind: 'folder', id: node.id, title, children };
}

function sanitizeTreeNode(raw: unknown): WorkBrowserTreeNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = (raw as { kind?: unknown }).kind;
  if (kind === 'folder') return sanitizeFolderNode(raw);
  if (kind === 'bookmark') return sanitizeBookmarkNode(raw);
  return null;
}

export function parseWorkBrowserFavorites(raw: string | null): WorkBrowserFavoritesSnapshot {
  try {
    if (!raw) return emptySnapshot();
    const parsed = JSON.parse(raw) as Partial<WorkBrowserFavoritesSnapshot>;
    const roots = Array.isArray(parsed.roots)
      ? parsed.roots.map((node) => sanitizeTreeNode(node)).filter((node): node is WorkBrowserTreeNode => node !== null)
      : [];
    const lastUrl = typeof parsed.lastUrl === 'string' ? normalizeWorkBrowserUrl(parsed.lastUrl) : parsed.lastUrl === null ? null : null;
    const homeUrl = typeof parsed.homeUrl === 'string' ? normalizeWorkBrowserUrl(parsed.homeUrl) : parsed.homeUrl === null ? null : null;
    return { roots, lastUrl, homeUrl };
  } catch {
    return emptySnapshot();
  }
}

export function readWorkBrowserFavorites(projectId: string): WorkBrowserFavoritesSnapshot {
  try {
    return parseWorkBrowserFavorites(localStorage.getItem(getWorkBrowserFavoritesStorageKey(projectId)));
  } catch {
    return emptySnapshot();
  }
}

function writeWorkBrowserFavorites(projectId: string, snapshot: WorkBrowserFavoritesSnapshot): void {
  try {
    localStorage.setItem(getWorkBrowserFavoritesStorageKey(projectId), JSON.stringify(snapshot));
  } catch {
    /* localStorage may be unavailable */
  }
  const listeners = favoritesListeners.get(projectId);
  if (!listeners || listeners.size === 0) return;
  queueMicrotask(() => {
    const current = favoritesListeners.get(projectId);
    if (!current || current.size === 0) return;
    const latest = readWorkBrowserFavorites(projectId);
    for (const listener of [...current]) {
      try {
        listener(latest);
      } catch {
        /* isolate subscriber errors */
      }
    }
  });
}

function mutateWorkBrowserFavorites(
  projectId: string,
  mutate: (snapshot: WorkBrowserFavoritesSnapshot) => WorkBrowserFavoritesSnapshot,
): WorkBrowserFavoritesSnapshot {
  const next = mutate(readWorkBrowserFavorites(projectId));
  writeWorkBrowserFavorites(projectId, next);
  return next;
}

export function readWorkBrowserLastUrl(projectId: string): string | null {
  return readWorkBrowserFavorites(projectId).lastUrl;
}

export function writeWorkBrowserLastUrl(projectId: string, url: string | null): void {
  const normalized = url === null ? null : normalizeWorkBrowserUrl(url);
  if (url !== null && normalized === null) return;
  mutateWorkBrowserFavorites(projectId, (snapshot) => ({
    ...snapshot,
    lastUrl: normalized,
  }));
}

export function readWorkBrowserHomeUrl(projectId: string): string | null {
  return readWorkBrowserFavorites(projectId).homeUrl;
}

export function writeWorkBrowserHomeUrl(projectId: string, url: string | null): void {
  const normalized = url === null ? null : normalizeWorkBrowserUrl(url);
  if (url !== null && normalized === null) return;
  mutateWorkBrowserFavorites(projectId, (snapshot) => ({
    ...snapshot,
    homeUrl: normalized,
  }));
}

export function collectWorkBrowserBookmarkEntries(roots: WorkBrowserTreeNode[]): Array<{ title: string; url: string }> {
  const entries: Array<{ title: string; url: string }> = [];
  const walk = (nodes: WorkBrowserTreeNode[]) => {
    for (const node of nodes) {
      if (isWorkBrowserBookmarkNode(node)) entries.push({ title: node.title, url: node.url });
      else if (isWorkBrowserFolderNode(node)) walk(node.children);
    }
  };
  walk(roots);
  return entries;
}

type TreeLocation = {
  parent: WorkBrowserFolderNode | null;
  index: number;
  node: WorkBrowserTreeNode;
};

function findTreeNode(roots: WorkBrowserTreeNode[], nodeId: string, parent: WorkBrowserFolderNode | null = null): TreeLocation | null {
  for (let index = 0; index < roots.length; index += 1) {
    const node = roots[index];
    if (node.id === nodeId) return { parent, index, node };
    if (isWorkBrowserFolderNode(node)) {
      const nested = findTreeNode(node.children, nodeId, node);
      if (nested) return nested;
    }
  }
  return null;
}

function folderChildren(snapshot: WorkBrowserFavoritesSnapshot, parentId: string | null | undefined): WorkBrowserTreeNode[] {
  if (!parentId) return snapshot.roots;
  const location = findTreeNode(snapshot.roots, parentId);
  if (!location || !isWorkBrowserFolderNode(location.node)) return [];
  return location.node.children;
}

function appendNode(snapshot: WorkBrowserFavoritesSnapshot, parentId: string | null | undefined, node: WorkBrowserTreeNode): boolean {
  if (!parentId) {
    snapshot.roots.push(node);
    return true;
  }
  const location = findTreeNode(snapshot.roots, parentId);
  if (!location || !isWorkBrowserFolderNode(location.node)) return false;
  location.node.children.push(node);
  return true;
}

export function createWorkBrowserFolder(projectId: string, title: string, parentId?: string | null): WorkBrowserFolderNode | null {
  const normalizedTitle = sanitizeTitle(title);
  if (!normalizedTitle) return null;

  const folder: WorkBrowserFolderNode = {
    kind: 'folder',
    id: newWorkBrowserNodeId(),
    title: normalizedTitle,
    children: [],
  };

  let created: WorkBrowserFolderNode | null = null;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const next = structuredClone(snapshot);
    if (!appendNode(next, parentId, folder)) return snapshot;
    created = folder;
    return next;
  });
  return created;
}

export function createWorkBrowserBookmark(projectId: string, title: string, url: string, parentId?: string | null): WorkBrowserBookmarkNode | null {
  const normalizedTitle = sanitizeTitle(title);
  const normalizedUrl = normalizeWorkBrowserUrl(url);
  if (!normalizedTitle || !normalizedUrl) return null;

  const bookmark: WorkBrowserBookmarkNode = {
    kind: 'bookmark',
    id: newWorkBrowserNodeId(),
    title: normalizedTitle,
    url: normalizedUrl,
  };

  let created: WorkBrowserBookmarkNode | null = null;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const next = structuredClone(snapshot);
    if (!appendNode(next, parentId, bookmark)) return snapshot;
    created = bookmark;
    return next;
  });
  return created;
}

export function renameWorkBrowserNode(projectId: string, nodeId: string, title: string): boolean {
  const normalizedTitle = sanitizeTitle(title);
  if (!normalizedTitle) return false;

  let updated = false;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const location = findTreeNode(snapshot.roots, nodeId);
    if (!location) return snapshot;
    const next = structuredClone(snapshot);
    const target = findTreeNode(next.roots, nodeId);
    if (!target) return snapshot;
    target.node.title = normalizedTitle;
    updated = true;
    return next;
  });
  return updated;
}

export function updateWorkBrowserBookmarkUrl(projectId: string, nodeId: string, url: string): boolean {
  const normalizedUrl = normalizeWorkBrowserUrl(url);
  if (!normalizedUrl) return false;

  let updated = false;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const location = findTreeNode(snapshot.roots, nodeId);
    if (!location || !isWorkBrowserBookmarkNode(location.node)) return snapshot;
    const next = structuredClone(snapshot);
    const target = findTreeNode(next.roots, nodeId);
    if (!target || !isWorkBrowserBookmarkNode(target.node)) return snapshot;
    target.node.url = normalizedUrl;
    updated = true;
    return next;
  });
  return updated;
}

export function deleteWorkBrowserNode(projectId: string, nodeId: string): boolean {
  let deleted = false;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const location = findTreeNode(snapshot.roots, nodeId);
    if (!location) return snapshot;
    const next = structuredClone(snapshot);
    const target = findTreeNode(next.roots, nodeId);
    if (!target) return snapshot;
    const siblings = target.parent ? target.parent.children : next.roots;
    siblings.splice(target.index, 1);
    deleted = true;
    return next;
  });
  return deleted;
}

export function moveWorkBrowserNode(projectId: string, nodeId: string, newParentId?: string | null): boolean {
  let moved = false;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const source = findTreeNode(snapshot.roots, nodeId);
    if (!source) return snapshot;

    const next = structuredClone(snapshot);
    const clonedSource = findTreeNode(next.roots, nodeId);
    if (!clonedSource) return snapshot;

    if (newParentId) {
      if (newParentId === nodeId) return snapshot;
      const destination = findTreeNode(next.roots, newParentId);
      if (!destination || !isWorkBrowserFolderNode(destination.node)) return snapshot;
      if (findTreeNode(destination.node.children, nodeId, destination.node)) return snapshot;
    }

    const sourceSiblings = clonedSource.parent ? clonedSource.parent.children : next.roots;
    const [node] = sourceSiblings.splice(clonedSource.index, 1);
    if (!node) return snapshot;

    if (!appendNode(next, newParentId, node)) {
      sourceSiblings.splice(clonedSource.index, 0, node);
      return snapshot;
    }

    moved = true;
    return next;
  });
  return moved;
}

export function listWorkBrowserFolderChildren(projectId: string, parentId?: string | null): WorkBrowserTreeNode[] {
  return [...folderChildren(readWorkBrowserFavorites(projectId), parentId)];
}

export function replaceWorkBrowserBookmarkTree(projectId: string, importedNodes: WorkBrowserTreeNode[]): number {
  const sanitized = importedNodes.map((node) => sanitizeTreeNode(node)).filter((node): node is WorkBrowserTreeNode => node !== null);
  let addedCount = 0;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const existingUrls = new Set<string>();
    const dedupe = (nodes: WorkBrowserTreeNode[]): WorkBrowserTreeNode[] => {
      const out: WorkBrowserTreeNode[] = [];
      for (const node of nodes) {
        if (isWorkBrowserBookmarkNode(node)) {
          if (existingUrls.has(node.url)) continue;
          existingUrls.add(node.url);
          addedCount += 1;
          out.push({ ...node, id: newWorkBrowserNodeId() });
        } else {
          const children = dedupe(node.children);
          if (children.length > 0) {
            out.push({
              kind: 'folder',
              id: newWorkBrowserNodeId(),
              title: node.title,
              children,
            });
          }
        }
      }
      return out;
    };
    return {
      ...snapshot,
      roots: dedupe(sanitized),
    };
  });
  return addedCount;
}

export function importWorkBrowserBookmarkTree(projectId: string, importedNodes: WorkBrowserTreeNode[], folderTitle?: string): number {
  const sanitized = importedNodes.map((node) => sanitizeTreeNode(node)).filter((node): node is WorkBrowserTreeNode => node !== null);
  if (sanitized.length === 0) return 0;

  let addedCount = 0;
  mutateWorkBrowserFavorites(projectId, (snapshot) => {
    const next = structuredClone(snapshot);
    const existingUrls = new Set(collectWorkBrowserBookmarkEntries(next.roots).map((entry) => entry.url));

    const dedupe = (nodes: WorkBrowserTreeNode[]): WorkBrowserTreeNode[] => {
      const out: WorkBrowserTreeNode[] = [];
      for (const node of nodes) {
        if (isWorkBrowserBookmarkNode(node)) {
          if (existingUrls.has(node.url)) continue;
          existingUrls.add(node.url);
          addedCount += 1;
          out.push({ ...node, id: newWorkBrowserNodeId() });
        } else {
          const children = dedupe(node.children);
          if (children.length > 0) {
            out.push({
              kind: 'folder',
              id: newWorkBrowserNodeId(),
              title: node.title,
              children,
            });
          }
        }
      }
      return out;
    };

    const filtered = dedupe(sanitized);
    if (filtered.length === 0) return snapshot;

    const cleanFolderTitle = folderTitle?.trim();
    if (cleanFolderTitle) {
      next.roots.push({
        kind: 'folder',
        id: newWorkBrowserNodeId(),
        title: cleanFolderTitle,
        children: filtered,
      });
    } else {
      next.roots.push(...filtered);
    }
    return next;
  });
  return addedCount;
}
