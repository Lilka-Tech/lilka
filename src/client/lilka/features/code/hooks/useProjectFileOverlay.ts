import { useMemo } from 'react';
import { useProjectChanges } from '@/client/lilka/features/change-scopes/hooks/useProjectChanges';
import {
  buildOverlayEntries,
  detectPathConflicts,
  type ProjectFileConflict,
  type ProjectFileOpenTarget,
  type ProjectFileOverlayEntry,
  type ProjectScopeSummary,
} from '@/client/lilka/features/code/utils/projectFileOverlay';
import { filterActionablePendingScopes } from '@/client/lilka/features/code/utils/coworkPendingScopes';

export function useProjectFileOverlay(projectId: string | null, projectRoot: string, enabled = true) {
  const projectChanges = useProjectChanges(projectId, enabled && Boolean(projectId));

  const allPendingScopes = useMemo(() => {
    const scopes = (projectChanges.data?.scopes ?? []) as ProjectScopeSummary[];
    return scopes.filter((scope) => !scope.readOnly && scope.status !== 'integrated');
  }, [projectChanges.data?.scopes]);

  const overlayEntries = useMemo(
    () => (projectRoot ? buildOverlayEntries(allPendingScopes, projectRoot) : []),
    [allPendingScopes, projectRoot],
  );

  const overlayCountByScopeId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of overlayEntries) {
      counts.set(entry.scopeId, (counts.get(entry.scopeId) ?? 0) + 1);
    }
    return counts;
  }, [overlayEntries]);

  const pendingScopes = useMemo(
    () => filterActionablePendingScopes(allPendingScopes, overlayCountByScopeId),
    [allPendingScopes, overlayCountByScopeId],
  );

  const conflicts = useMemo(() => detectPathConflicts(overlayEntries), [overlayEntries]);

  const bindingsByDisplayPath = useMemo(() => {
    const map = new Map<string, ProjectFileOpenTarget>();
    for (const entry of overlayEntries) {
      map.set(entry.displayAbsolutePath, {
        displayAbsolutePath: entry.displayAbsolutePath,
        worktreeAbsolutePath: entry.worktreeAbsolutePath,
        scopeId: entry.scopeId,
        scopeLabel: entry.scopeLabel,
        ownerKind: entry.ownerKind,
        normalizedPath: entry.normalizedPath,
      });
    }
    return map;
  }, [overlayEntries]);

  return {
    pendingScopes,
    allPendingScopes,
    overlayEntries,
    conflicts: [...conflicts.values()] as ProjectFileConflict[],
    bindingsByDisplayPath,
    isLoading: projectChanges.isLoading,
    refetch: projectChanges.refetch,
  };
}

export type { ProjectFileConflict, ProjectFileOpenTarget, ProjectFileOverlayEntry, ProjectScopeSummary };
