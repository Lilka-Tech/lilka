import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  error: { message: string } | null;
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

  const [tabs, setTabs] = useState<{ parentId: string | null; ids: string[]; active: string | null; ready: boolean }>({
    parentId: null,
    ids: [],
    active: null,
    ready: false,
  });
  const [creationError, setCreationError] = useState<{ parentId: string; error: Error } | null>(null);
  const parentRef = useRef(parentConversationId);
  parentRef.current = parentConversationId;
  const inFlight = useRef(new Map<string, Promise<string | null>>());
  const newlyCreated = useRef(new Map<string, Set<string>>());
  const scoped = tabs.parentId === parentConversationId;
  const openTabIds = scoped ? tabs.ids : [];
  const activeTabId = scoped ? tabs.active : null;

  const persistTabs = useCallback((parentId: string, ids: string[]) => {
    const stored = readStoredSideChatTabs();
    writeStoredSideChatTabs({ ...stored, [parentId]: ids });
  }, []);

  useEffect(() => {
    if (!parentConversationId) {
      setTabs({ parentId: null, ids: [], active: null, ready: true });
      return;
    }
    if (query.isLoading && children.length === 0) return;
    const existingIds = new Set(children.map((child) => String(child.id)));
    const fresh = newlyCreated.current.get(parentConversationId);
    const stored = readStoredSideChatTabs()[parentConversationId] ?? [];
    setTabs((current) => {
      const sameParent = current.parentId === parentConversationId;
      const ids = [...new Set([...stored, ...(sameParent ? current.ids : [])])].filter((id) => existingIds.has(id) || fresh?.has(id));
      return {
        parentId: parentConversationId,
        ids,
        active: sameParent && current.active && ids.includes(current.active) ? current.active : (ids[0] ?? null),
        ready: true,
      };
    });
    if (fresh) for (const id of existingIds) fresh.delete(id);
  }, [parentConversationId, children, query.isLoading]);

  const createMutation = trpc.conversationRouter.createSideChat.useMutation();

  const createSideChat = useCallback((): Promise<string | null> => {
    if (!parentConversationId) return Promise.resolve(null);
    const existing = inFlight.current.get(parentConversationId);
    if (existing) return existing;
    const parentId = parentConversationId;
    setCreationError(null);
    const request = createMutation
      .mutateAsync({ parentConversationId: parentId as UUID })
      .then((created) => {
        const childId = created.id;
        utils.conversationRouter.queryConversationById.setData({ id: childId as UUID }, created);
        utils.conversationRouter.querySideChildren.setData({ parentConversationId: parentId as UUID }, (previous) =>
          previous?.some((child) => child.id === childId) ? previous : [...(previous ?? []), created],
        );
        const fresh = newlyCreated.current.get(parentId) ?? new Set<string>();
        fresh.add(childId);
        newlyCreated.current.set(parentId, fresh);
        const stored = readStoredSideChatTabs()[parentId] ?? [];
        persistTabs(parentId, [...new Set([...stored, childId])]);
        // A slow response from A must not open A's child inside parent B.
        if (parentRef.current === parentId)
          setTabs((current) => ({
            parentId,
            ids: [...new Set([...(current.parentId === parentId ? current.ids : []), childId])],
            active: childId,
            ready: true,
          }));
        void utils.conversationRouter.querySideChildren.invalidate({ parentConversationId: parentId as UUID });
        if (created.projectId) projectSyncOrchestrator.markDirtyAndSchedule(created.projectId);
        return childId;
      })
      .catch((cause) => {
        const error = cause instanceof Error ? cause : new Error(String(cause));
        if (parentRef.current === parentId) setCreationError({ parentId, error });
        throw error;
      })
      .finally(() => {
        inFlight.current.delete(parentId);
      });
    inFlight.current.set(parentId, request);
    return request;
  }, [parentConversationId, createMutation, persistTabs, utils]);

  const openTab = useCallback(
    (childId: string) => {
      if (!parentConversationId) return;
      setTabs((current) => {
        const ids = [...new Set([...(current.parentId === parentConversationId ? current.ids : []), childId])];
        persistTabs(parentConversationId, ids);
        return { parentId: parentConversationId, ids, active: childId, ready: true };
      });
    },
    [parentConversationId, persistTabs],
  );

  const closeTab = useCallback(
    (childId: string) => {
      if (!parentConversationId) return;
      setTabs((current) => {
        if (current.parentId !== parentConversationId) return current;
        const ids = current.ids.filter((id) => id !== childId);
        persistTabs(parentConversationId, ids);
        return { ...current, ids, active: current.active === childId ? (ids.at(-1) ?? null) : current.active };
      });
    },
    [parentConversationId, persistTabs],
  );

  return {
    children,
    openTabIds,
    activeTabId,
    isLoading: query.isLoading || !scoped || !tabs.ready,
    createSideChat,
    openTab,
    closeTab,
    isCreating: Boolean(parentConversationId && inFlight.current.has(parentConversationId)),
    error: creationError?.parentId === parentConversationId ? creationError.error : (query.error ?? null),
  };
}
