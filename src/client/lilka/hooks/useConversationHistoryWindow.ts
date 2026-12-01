import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { type HistoryPosition, readHistoryPosition, writeHistoryPosition } from './history-window-position';
import { retainPresentationQuery } from './presentation-query-residency';
import { useResidentPayloadLease } from './useResidentPayloadLease';

/** One server-bounded page is resident. Cursor navigation replaces, never concatenates pages. */
export function useConversationHistoryWindow(
  conversationId: string,
  enabled: boolean,
  metadataRevision: number,
  kind: 'conversation' | 'task' = 'conversation',
) {
  const utils = trpc.useUtils();
  const storageKey = `${kind}:${conversationId}`;
  const [position, setPosition] = useState<HistoryPosition>(() => readHistoryPosition(storageKey, conversationId));
  const [searchInput, setSearchInput] = useState(position.search ?? '');
  const [search, setSearch] = useState(position.search ?? '');
  useEffect(() => {
    const restored = readHistoryPosition(storageKey, conversationId);
    setPosition(restored);
    setSearch(restored.search ?? '');
    setSearchInput(restored.search ?? '');
  }, [storageKey, conversationId]);
  useEffect(() => {
    if (searchInput === search) return;
    const timer = setTimeout(() => {
      setSearch(searchInput.slice(0, 200));
      setPosition({ conversationId, newer: [] });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput, search, conversationId]);
  const admitted = useResidentPayloadLease(kind === 'task' ? `task:${conversationId}` : conversationId, 2 * 1024 * 1024, enabled);
  const current = position.conversationId === conversationId ? position : readHistoryPosition(storageKey, conversationId);
  useEffect(() => writeHistoryPosition(storageKey, { ...current, search }), [storageKey, current, search]);
  const conversationQuery = trpc.messageRouter.queryConversationMessagesPage.useQuery(
    { conversationId: conversationId as UUID, before: current.before, limit: 100, search: search || undefined },
    { enabled: admitted && kind === 'conversation', gcTime: 0, staleTime: 0 },
  );
  const taskQuery = trpc.messageRouter.queryTaskMessagesPage.useQuery(
    { taskId: conversationId, before: current.before, limit: 100, search: search || undefined },
    { enabled: admitted && kind === 'task', gcTime: 0, staleTime: 0 },
  );
  const query = kind === 'conversation' ? conversationQuery : taskQuery;
  const queryIdentity = `${kind}:${conversationId}:${search}:${current.before?.id ?? 'latest'}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `queryIdentity` already encodes kind, conversationId, search and cursor, so it is the stable key for the retained query
  useEffect(() => {
    if (!admitted) return;
    return retainPresentationQuery(queryIdentity, () => {
      if (kind === 'conversation')
        void utils.messageRouter.queryConversationMessagesPage.reset({
          conversationId: conversationId as UUID,
          before: current.before,
          limit: 100,
          search: search || undefined,
        });
      else void utils.messageRouter.queryTaskMessagesPage.reset({ taskId: conversationId, before: current.before, limit: 100, search: search || undefined });
    });
  }, [admitted, queryIdentity, utils]);
  const refetchRef = useRef(query.refetch);
  refetchRef.current = query.refetch;
  const revision = useRef(metadataRevision);
  useEffect(() => {
    if (revision.current === metadataRevision) return;
    revision.current = metadataRevision;
    if (enabled && !current.before) void refetchRef.current();
  }, [metadataRevision, enabled, current.before]);
  const older = useCallback(() => {
    const cursor = query.data?.nextCursor;
    if (!cursor) return;
    setPosition({ conversationId, before: cursor, newer: [...current.newer.slice(-127), current.before] });
  }, [conversationId, current, query.data?.nextCursor]);
  const newer = useCallback(() => {
    if (!current.newer.length) return;
    setPosition({ conversationId, before: current.newer.at(-1), newer: current.newer.slice(0, -1) });
  }, [conversationId, current]);
  return {
    messages: admitted ? (query.data?.messages ?? []) : [],
    waitingForBudget: enabled && !admitted,
    isLoading: query.isLoading,
    error: query.error,
    navigation: {
      search: searchInput,
      setSearch: setSearchInput,
      pageKey: `${conversationId}:${search}:${current.before?.id ?? 'latest'}`,
      older: query.data?.nextCursor ? older : null,
      newer: current.newer.length ? newer : null,
      isLoading: query.isFetching,
      historical: Boolean(current.before),
    },
  };
}
export interface ConversationHistoryNavigation {
  search: string;
  setSearch: (value: string) => void;
  pageKey: string;
  older: (() => void) | null;
  newer: (() => void) | null;
  isLoading: boolean;
  historical: boolean;
}
