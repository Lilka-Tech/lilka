import { useCallback, useEffect, useMemo, useState } from 'react';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { ProjectFileConflict, ProjectFileOverlayEntry, ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { formatScopePanelTitle } from '@/client/lilka/features/code/utils/coworkPendingScopes';
import {
  buildConflictEditTargets,
  buildRepositoryEditTarget,
  buildSingleScopeCompareTargets,
  resolvePathConflictViewMode,
  type ConflictEditTarget,
  type PathConflictViewMode,
} from '@/client/lilka/features/code/utils/pathConflictState';

type TargetDraft = {
  savedContent: string;
  draftContent: string;
  isDirty: boolean;
  isLoading: boolean;
  error: string | null;
};

type RepositoryProbe = 'pending' | 'exists' | 'missing';

function emptyDraft(): TargetDraft {
  return { savedContent: '', draftContent: '', isDirty: false, isLoading: true, error: null };
}

function resolveRepositoryCandidatePath(input: {
  conflict: ProjectFileConflict | null;
  singleScopeEntry: ProjectFileOverlayEntry | null;
  projectRoot: string;
  normalizedPath: string;
}): string {
  if (input.conflict) {
    const overlayPath = input.conflict.entries.find((entry) => entry.normalizedPath === input.normalizedPath)?.displayAbsolutePath;
    return overlayPath ?? buildRepositoryEditTarget(input.projectRoot, input.normalizedPath).absolutePath;
  }
  if (input.singleScopeEntry) {
    return input.singleScopeEntry.displayAbsolutePath;
  }
  return buildRepositoryEditTarget(input.projectRoot, input.normalizedPath).absolutePath;
}

async function readTargetContent(
  target: ConflictEditTarget,
  normalizedPath: string,
  workspaceBoundaryRoot: string,
): Promise<string> {
  if (target.kind === 'repository') {
    const result = await trpcClient.changeScopeRouter.readProjectRepositoryFile.query({
      absolutePath: target.absolutePath,
      normalizedPath,
    });
    return result.content;
  }
  if (!target.scopeId) throw new Error('Workspace alvo inválido.');
  const result = await trpcClient.changeScopeRouter.readScopeWorkspaceFile.query({
    scopeId: target.scopeId,
    normalizedPath,
  });
  return result.content;
}

export function usePathConflictEditor(input: {
  conflict: ProjectFileConflict | null;
  singleScopeEntry: ProjectFileOverlayEntry | null;
  normalizedPath: string;
  projectRoot: string;
  workspaceBoundaryRoot: string;
  pendingScopes: ProjectScopeSummary[];
  enabled: boolean;
}) {
  const utils = trpc.useUtils();
  const [repositoryProbe, setRepositoryProbe] = useState<RepositoryProbe>('pending');
  const [repositoryAbsolutePath, setRepositoryAbsolutePath] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Map<string, TargetDraft>>(() => new Map());
  const [reloadToken, setReloadToken] = useState(0);
  const [savingTargetId, setSavingTargetId] = useState<string | null>(null);

  const scopeLabelById = useMemo(
    () => new Map(input.pendingScopes.map((scope) => [scope.id, formatScopePanelTitle(scope)])),
    [input.pendingScopes],
  );

  const includeRepository = repositoryProbe !== 'missing';

  const targets = useMemo(() => {
    if (input.singleScopeEntry) {
      return buildSingleScopeCompareTargets(
        input.singleScopeEntry,
        input.projectRoot,
        includeRepository,
        scopeLabelById,
        repositoryAbsolutePath ?? undefined,
      );
    }
    if (!input.conflict || !input.projectRoot) return [] as ConflictEditTarget[];
    return buildConflictEditTargets(
      input.conflict,
      input.projectRoot,
      includeRepository,
      scopeLabelById,
      repositoryAbsolutePath ?? undefined,
    );
  }, [includeRepository, input.conflict, input.projectRoot, input.singleScopeEntry, repositoryAbsolutePath, scopeLabelById]);

  useEffect(() => {
    const shouldProbe = input.enabled && input.projectRoot && (input.conflict || input.singleScopeEntry);
    if (!shouldProbe) {
      setRepositoryProbe('missing');
      setRepositoryAbsolutePath(null);
      return;
    }
    let cancelled = false;
    setRepositoryProbe('pending');
    const candidatePath = resolveRepositoryCandidatePath({
      conflict: input.conflict,
      singleScopeEntry: input.singleScopeEntry,
      projectRoot: input.projectRoot,
      normalizedPath: input.normalizedPath,
    });
    void trpcClient.changeScopeRouter.readProjectRepositoryFile
      .query({ absolutePath: candidatePath, normalizedPath: input.normalizedPath })
      .then((result) => {
        if (!cancelled) {
          setRepositoryAbsolutePath(result.absolutePath);
          setRepositoryProbe('exists');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRepositoryAbsolutePath(null);
          setRepositoryProbe('missing');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [input.conflict, input.enabled, input.normalizedPath, input.projectRoot, input.singleScopeEntry]);

  useEffect(() => {
    if (!input.enabled || targets.length === 0) {
      setDrafts(new Map());
      return;
    }
    let cancelled = false;
    setDrafts((current) => {
      const next = new Map(current);
      for (const target of targets) {
        if (!next.has(target.id)) next.set(target.id, emptyDraft());
      }
      for (const targetId of [...next.keys()]) {
        if (!targets.some((target) => target.id === targetId)) next.delete(targetId);
      }
      return next;
    });
    void (async () => {
      const next = new Map<string, TargetDraft>();
      for (const target of targets) {
        try {
          const content = await readTargetContent(target, input.normalizedPath, input.workspaceBoundaryRoot);
          if (cancelled) return;
          next.set(target.id, {
            savedContent: content,
            draftContent: content,
            isDirty: false,
            isLoading: false,
            error: null,
          });
        } catch (error) {
          if (cancelled) return;
          next.set(target.id, {
            savedContent: '',
            draftContent: '',
            isDirty: false,
            isLoading: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      if (!cancelled) setDrafts(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [input.enabled, input.normalizedPath, input.workspaceBoundaryRoot, reloadToken, targets]);

  const repositoryContent = useMemo(() => {
    const draft = drafts.get('__repository__');
    return draft && !draft.isLoading && !draft.error ? draft.savedContent : null;
  }, [drafts]);

  const workspaceContents = useMemo(
    () =>
      targets
        .filter((target) => target.kind === 'workspace')
        .map((target) => drafts.get(target.id)?.savedContent ?? ''),
    [drafts, targets],
  );

  const viewMode: PathConflictViewMode = useMemo(
    () =>
      resolvePathConflictViewMode({
        repositoryContent,
        workspaceContents,
      }),
    [repositoryContent, workspaceContents],
  );

  const mergedTarget = useMemo(
    () => (viewMode === 'merged' ? (targets.find((target) => target.kind === 'repository') ?? null) : null),
    [targets, viewMode],
  );

  const updateDraft = useCallback((targetId: string, draftContent: string) => {
    setDrafts((current) => {
      const existing = current.get(targetId);
      if (!existing) return current;
      const next = new Map(current);
      next.set(targetId, {
        ...existing,
        draftContent,
        isDirty: draftContent !== existing.savedContent,
      });
      return next;
    });
  }, []);

  const resetDraft = useCallback((targetId: string) => {
    setDrafts((current) => {
      const existing = current.get(targetId);
      if (!existing) return current;
      const next = new Map(current);
      next.set(targetId, {
        ...existing,
        draftContent: existing.savedContent,
        isDirty: false,
        error: null,
      });
      return next;
    });
  }, []);

  const saveTarget = useCallback(
    async (targetId: string) => {
      const target = targets.find((item) => item.id === targetId);
      const draft = drafts.get(targetId);
      if (!target || !draft) return;
      setSavingTargetId(targetId);
      try {
        if (target.kind === 'repository') {
          const writeResult = await trpcClient.changeScopeRouter.writeProjectRepositoryFile.mutate({
            absolutePath: target.absolutePath,
            normalizedPath: input.normalizedPath,
            content: draft.draftContent,
          });
          if (writeResult.absolutePath !== target.absolutePath) {
            setRepositoryAbsolutePath(writeResult.absolutePath);
          }
          await utils.changeScopeRouter.queryProjectPathDiff.invalidate({
            absolutePath: writeResult.absolutePath,
            normalizedPath: input.normalizedPath,
          });
          await utils.changeScopeRouter.queryProjectPathDiff.refetch({
            absolutePath: writeResult.absolutePath,
            normalizedPath: input.normalizedPath,
          });
          window.dispatchEvent(new Event('lilka:code:refresh-git'));
        } else if (target.scopeId) {
          await trpcClient.changeScopeRouter.writeScopeWorkspaceFile.mutate({
            scopeId: target.scopeId,
            normalizedPath: input.normalizedPath,
            content: draft.draftContent,
          });
          await utils.changeScopeRouter.queryChangeScopeDiff.invalidate({ scopeId: target.scopeId });
          await utils.changeScopeRouter.queryChangeScopeDiff.refetch({ scopeId: target.scopeId });
        }
        setDrafts((current) => {
          const existing = current.get(targetId);
          if (!existing) return current;
          const next = new Map(current);
          next.set(targetId, {
            ...existing,
            savedContent: draft.draftContent,
            draftContent: draft.draftContent,
            isDirty: false,
            error: null,
          });
          return next;
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setDrafts((current) => {
          const existing = current.get(targetId);
          if (!existing) return current;
          const next = new Map(current);
          next.set(targetId, { ...existing, error: message });
          return next;
        });
        throw error;
      } finally {
        setSavingTargetId(null);
      }
    },
    [drafts, input.normalizedPath, input.workspaceBoundaryRoot, targets, utils.changeScopeRouter.queryChangeScopeDiff, utils.changeScopeRouter.queryProjectPathDiff],
  );

  return {
    targets,
    drafts,
    viewMode,
    mergedTarget,
    repositoryExists: repositoryProbe === 'exists',
    updateDraft,
    resetDraft,
    saveTarget,
    savingTargetId,
    reload: () => setReloadToken((value) => value + 1),
  };
}
