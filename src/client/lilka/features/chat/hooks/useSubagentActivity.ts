import { useSharedGenerationActivity } from '@/client/lilka/hooks/useSharedGenerationActivity';
import { useUnreadCompletions } from './useUnreadCompletions';

export interface SubagentActivity {
  /** Child ids with a generation currently running on the server. */
  generatingIds: ReadonlySet<string>;
  /** Child ids that completed a reply the user has not yet seen. */
  unreadIds: ReadonlySet<string>;
}


/**
 * useSubagentActivity — mirrors the main chat sidebar's activity model for the
 * subagents list. It polls the server for which child conversations have a live
 * generation, and tracks unread completions per child (persisted via
 * {@link useUnreadCompletions}). The currently-open child is the "active" one
 * whose unread marker clears on view.
 */
export function useSubagentActivity(childIds: string[], activeChildId: string | null, visible: boolean): SubagentActivity {
  const generatingIds = useSharedGenerationActivity(childIds, visible);

  const unreadIds = useUnreadCompletions(generatingIds, activeChildId, visible);

  return { generatingIds, unreadIds };
}
