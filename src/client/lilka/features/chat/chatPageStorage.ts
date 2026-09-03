import type { SidebarView } from '@/client/lilka/components/molecules/SidebarViewToggle';

/* ------------------------------------------------------------------ */
/*  Session storage helpers for sidebar view persistence               */
/* ------------------------------------------------------------------ */

const SIDEBAR_VIEW_KEY = 'lilka:chat:sidebarView';
const CHAT_DRAFTS_KEY = 'lilka:chat:drafts';

export type StoredChatDrafts = Record<string, { text: string }>;

export function readStoredChatDrafts(): StoredChatDrafts {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_DRAFTS_KEY) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([key, value]) => {
        if (!value || typeof value !== 'object' || typeof (value as { text?: unknown }).text !== 'string') return [];
        return [[key, { text: (value as { text: string }).text }]];
      }),
    );
  } catch {
    return {};
  }
}

export function writeStoredChatDrafts(drafts: StoredChatDrafts): void {
  try {
    localStorage.setItem(CHAT_DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    /* SSR or restricted storage */
  }
}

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
