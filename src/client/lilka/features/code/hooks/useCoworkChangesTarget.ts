import { useMemo } from 'react';
import { useProjectChanges } from '@/client/lilka/features/change-scopes/hooks/useProjectChanges';
import { useCoworkActiveConversationId, useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';

export interface CoworkChangesTarget {
  projectId: string | null;
  conversationId: string | null;
  taskId: string | null;
  usingFallbackScope: boolean;
  fallbackScopeLabel: string | null;
}

/** Resolves which conversation/task should drive Cowork's unified changes panel. */
export function useCoworkChangesTarget(): CoworkChangesTarget {
  const cowork = useCoworkWorkspace();
  const projectId = cowork?.projectScope.projectId ?? null;
  const supportsConversationChanges = cowork?.projectScope.project.supportsConversationChanges ?? false;
  const projectChanges = useProjectChanges(projectId, Boolean(projectId) && supportsConversationChanges);

  const explicitConversationId = useCoworkActiveConversationId();
  const explicitTaskId = cowork?.category === 'tasks' ? cowork.taskId : null;

  const fallbackScope = useMemo(() => {
    if (explicitConversationId || explicitTaskId || !projectChanges.data?.scopes.length) return null;
    return (
      [...projectChanges.data.scopes]
        .filter((scope) => scope.owner.kind === 'agent_run' && scope.fileCount > 0)
        .sort(
          (left, right) =>
            new Date(right.lastMeaningfulActivityAt ?? right.updatedAt).getTime() -
            new Date(left.lastMeaningfulActivityAt ?? left.updatedAt).getTime(),
        )[0] ?? null
    );
  }, [explicitConversationId, explicitTaskId, projectChanges.data?.scopes]);

  const conversationId =
    explicitConversationId ??
    (fallbackScope?.owner.kind === 'agent_run' ? fallbackScope.owner.conversationId : null);
  const taskId = explicitTaskId ?? null;

  return {
    projectId,
    conversationId,
    taskId,
    usingFallbackScope: !explicitConversationId && !explicitTaskId && Boolean(fallbackScope),
    fallbackScopeLabel: fallbackScope?.label ?? null,
  };
}
