import type { SidebarView } from '@/client/lilka/components/molecules/SidebarViewToggle';

/* ------------------------------------------------------------------ */
/*  Session storage helpers for sidebar view persistence               */
/* ------------------------------------------------------------------ */

const SIDEBAR_VIEW_KEY = 'lilka:chat:sidebarView';

export function readStoredSidebarView(): SidebarView {
  try {
    const stored = sessionStorage.getItem(SIDEBAR_VIEW_KEY);
    if (stored === 'conversations' || stored === 'projects' || stored === 'agencies' || stored === 'agents') return stored;
  } catch {
    /* SSR or restricted storage */
  }
  return 'conversations';
}

export function writeStoredSidebarView(view: SidebarView): void {
  try {
    sessionStorage.setItem(SIDEBAR_VIEW_KEY, view);
  } catch {
    /* SSR or restricted storage */
  }
}
