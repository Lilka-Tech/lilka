import { normalizeProjectWorkspaceTab } from '@/client/lilka/lib/routes';

/**
 * True when a harness subview owns a collapsible left sidebar (sections list or
 * workshop explorer). Used by the titlebar to decide whether to offer a docked
 * collapse toggle for the current surface.
 */
export function harnessHasLeftSidebar(harnessSubview: string | null | undefined): boolean {
  return harnessSubview === 'workshop' || harnessSubview === 'resources' || harnessSubview === 'settings';
}

/**
 * Derives the active workspace tab, work view, and harness subview from the
 * current location. Shared by the titlebar chrome to position and toggle the
 * per-surface sidebars.
 */
export function projectWorkspaceContextFromPath(pathname: string, search: string) {
  const parts = pathname.split('/').filter(Boolean);
  const segment = parts[2];
  const activeTab = normalizeProjectWorkspaceTab(segment);
  const workView = segment === 'agencies' ? 'agencies' : new URLSearchParams(search).get('view');
  const harnessSubview = segment === 'harness' ? (parts[3] ?? null) : null;
  return { activeTab, workView, harnessSubview };
}
