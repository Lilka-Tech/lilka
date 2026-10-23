import { useEffect, useState } from 'react';
import { trpcClient } from '@/client/lilka/service';
import { useUnreadCompletions } from './useUnreadCompletions';

export interface SubagentActivity {
  /** Child ids with a generation currently running on the server. */
  generatingIds: ReadonlySet<string>;
  /** Child ids that completed a reply the user has not yet seen. */
  unreadIds: ReadonlySet<string>;
}

const EMPTY = new Set<string>();

/**
 * useSubagentActivity — mirrors the main chat sidebar's activity model for the
 * subagents list. It polls the server for which child conversations have a live
 * generation, and tracks unread completions per child (persisted via
 * {@link useUnreadCompletions}). The currently-open child is the "active" one
 * whose unread marker clears on view.
 */
export function useSubagentActivity(childIds: string[], activeChildId: string | null, visible: boolean): SubagentActivity {
  const [generatingIds, setGeneratingIds] = useState<ReadonlySet<string>>(EMPTY);
  const idsKey = childIds.join(',');

  // biome-ignore lint/correctness/useExhaustiveDependencies: idsKey tracks the array by value.
  useEffect(() => {
    if (!visible || childIds.length === 0) {
      setGeneratingIds(EMPTY);
      return;
    }
    let disposed = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const active = await trpcClient.messageRouter.queryActiveConversationGenerations.query({ conversationIds: childIds });
        if (!disposed) setGeneratingIds(new Set(active.conversationIds.map(String)));
      } catch {
        // A failed status read is not a terminal event; keep the last state.
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1_500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [idsKey, visible]);

  const unreadIds = useUnreadCompletions(generatingIds, activeChildId, visible);

  return { generatingIds, unreadIds };
}
