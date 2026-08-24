import { useMemo } from 'react';
import { useProjectChanges } from '@/client/lilka/features/change-scopes/hooks/useProjectChanges';
import {
  buildOverlayEntries,
  countUniqueOverlayPaths,
  detectPathConflicts,
  type ProjectFileConflict,
  type ProjectFileOpenTarget,
  type ProjectFileOverlayEntry,
  type ProjectScopeSummary,
} from '@/client/lilka/features/code/utils/projectFileOverlay';
import { dedupeScopesByOwner, filterActionablePendingScopes } from '@/client/lilka/features/code/utils/coworkPendingScopes';
import { isScopeIntegrated } from '@/client/lilka/features/code/utils/scopeIntegration';

export function useProjectFileOverlay(projectId: string | null, projectRoot: string, enabled = true) {
  const projectChanges = useProjectChanges(projectId, enabled && Boolean(projectId));

  const rawPendingScopes = useMemo(() => {
    const scopes = (projectChanges.data?.scopes ?? []) as ProjectScopeSummary[];
    return scopes.filter((scope) => !isScopeIntegrated(scope));
  }, [projectChanges.data?.scopes]);

  const overlayEntriesFromRaw = useMemo(
    () => (projectRoot ? buildOverlayEntries(rawPendingScopes, projectRoot) : []),
    [rawPendingScopes, projectRoot],
  );

  const overlayCountByScopeId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of overlayEntriesFromRaw) {
      counts.set(entry.scopeId, (counts.get(entry.scopeId) ?? 0) + 1);
    }
    for (const scope of rawPendingScopes) {
      if (!counts.has(scope.id)) counts.set(scope.id, scope.fileCount ?? 0);
    }
    return counts;
  }, [overlayEntriesFromRaw, rawPendingScopes]);

  const allPendingScopes = useMemo(
    () => dedupeScopesByOwner(rawPendingScopes, overlayCountByScopeId),
    [rawPendingScopes, overlayCountByScopeId],
  );

  const overlayEntries = useMemo(() => {
    const canonicalScopeIds = new Set(allPendingScopes.map((scope) => scope.id));
    return overlayEntriesFromRaw.filter((entry) => canonicalScopeIds.has(entry.scopeId));
  }, [allPendingScopes, overlayEntriesFromRaw]);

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
    uniqueChangePathCount: countUniqueOverlayPaths(overlayEntries),
    conflicts: [...conflicts.values()] as ProjectFileConflict[],
    bindingsByDisplayPath,
    isLoading: projectChanges.isLoading,
    refetch: projectChanges.refetch,
  };
}

export type { ProjectFileConflict, ProjectFileOpenTarget, ProjectFileOverlayEntry, ProjectScopeSummary };
