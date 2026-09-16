import { useCallback, useEffect, useMemo, useState } from 'react';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { readStoredSideChatTabs, writeStoredSideChatTabs } from '../chatPageStorage';

const SIDE_CHATS_STALE_TIME_MS = 15_000;

export type ClientSideChatItem = Omit<ConversationListItemResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

export interface UseSideChatsResult {
  /** Side chats derived from the parent, ordered by creation. */
  children: ClientSideChatItem[];
  /** Ids of the currently open tabs (subset of children that still exist). */
  openTabIds: string[];
  /** The active tab's conversation id, or null when none is open. */
  activeTabId: string | null;
  isLoading: boolean;
  /** Creates a new side chat and opens it as the active tab. Returns the child id. */
  createSideChat: () => Promise<string | null>;
  /** Marks a child tab as active (opening it if not already open). */
  openTab: (childId: string) => void;
  /** Closes a tab (does not delete the underlying conversation). */
  closeTab: (childId: string) => void;
  isCreating: boolean;
}

/**
 * useSideChats — manages the side chats (child conversations) of a parent chat
 * and the open-tab state for the side-chats drawer. Child conversations are
 * hidden from the main list; this hook is the only client entry point for them.
 * Open tabs are persisted per parent in session storage so reopening the drawer
 * restores the working set.
 */
export function useSideChats(parentConversationId: string | null): UseSideChatsResult {
  const utils = trpc.useUtils();

  const query = trpc.conversationRouter.querySideChildren.useQuery(
    { parentConversationId: (parentConversationId ?? '') as UUID },
    { enabled: Boolean(parentConversationId), staleTime: SIDE_CHATS_STALE_TIME_MS },
  );

  const children = useMemo(() => (query.data ?? []) as unknown as ClientSideChatItem[], [query.data]);

  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  const persistTabs = useCallback((parentId: string, ids: string[]) => {
    const stored = readStoredSideChatTabs();
    writeStoredSideChatTabs({ ...stored, [parentId]: ids });
  }, []);

  // Restore persisted open tabs for this parent, intersected with children that
  // still exist. Runs when the parent changes or the children list resolves.
  useEffect(() => {
    if (!parentConversationId) {
      setOpenTabIds([]);
      setActiveTabId(null);
      return;
    }
    // While the side-children query is still loading, keep the current tab set.
    // Resetting to [] here would briefly wipe tabs and hide them from the target
    // picker before the list resolves.
    if (query.isLoading && children.length === 0) return;

    const existingIds = new Set<string>(children.map((child) => String(child.id)));
    const stored = readStoredSideChatTabs()[parentConversationId] ?? [];
    const restored = stored.filter((id) => existingIds.has(id));
    setOpenTabIds((current) => {
      // Keep in-session tabs that were just opened/created but are not yet present
      // in the children query (create invalidates asynchronously).
      const inFlight = current.filter((id) => !existingIds.has(id));
      return [...new Set([...restored, ...inFlight])];
    });
    setActiveTabId((current) => {
      if (current && (restored.includes(current) || !existingIds.has(current))) return current;
      return restored[0] ?? null;
    });
  }, [parentConversationId, children, query.isLoading]);

  const createMutation = trpc.conversationRouter.createSideChat.useMutation();

  const createSideChat = useCallback(async (): Promise<string | null> => {
    if (!parentConversationId) return null;
    const created = await createMutation.mutateAsync({ parentConversationId: parentConversationId as UUID });
    const childId = created.id;
    // Prime the per-conversation cache so the pane mounts instantly (no extra
    // round-trip): the user should be able to start typing immediately.
    utils.conversationRouter.queryConversationById.setData({ id: childId as UUID }, created);
    setOpenTabIds((prev) => {
      const next = prev.includes(childId) ? prev : [...prev, childId];
      persistTabs(parentConversationId, next);
      return next;
    });
    setActiveTabId(childId);
    // Refresh the side-children list in the background; the tab is already open.
    void utils.conversationRouter.querySideChildren.invalidate({ parentConversationId: parentConversationId as UUID });
    if (created.projectId) projectSyncOrchestrator.markDirtyAndSchedule(created.projectId);
    return childId;
  }, [parentConversationId, createMutation, persistTabs, utils]);

  const openTab = useCallback(
    (childId: string) => {
      if (!parentConversationId) return;
      setOpenTabIds((prev) => {
        const next = prev.includes(childId) ? prev : [...prev, childId];
        persistTabs(parentConversationId, next);
        return next;
      });
      setActiveTabId(childId);
    },
    [parentConversationId, persistTabs],
  );

  const closeTab = useCallback(
    (childId: string) => {
      if (!parentConversationId) return;
      setOpenTabIds((prev) => {
        const next = prev.filter((id) => id !== childId);
        persistTabs(parentConversationId, next);
        setActiveTabId((current) => (current === childId ? (next.at(-1) ?? null) : current));
        return next;
      });
    },
    [parentConversationId, persistTabs],
  );

  return {
    children,
    openTabIds,
    activeTabId,
    isLoading: query.isLoading,
    createSideChat,
    openTab,
    closeTab,
    isCreating: createMutation.isPending,
  };
}
