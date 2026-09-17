import { useCallback, useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { WorkspaceSelection, WorktreeDescriptor } from '@/server/lilka/worktrees/domain/workspace-selection';
import { selectProjectWorkspace, toWorkspaceSelectionInput } from '../views/workspace-selection-input';

function useWorktreeQuery(projectId: string) {
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const repositories = worktrees.data?.repositories ?? [];
  return { worktrees, repositories };
}

/**
 * Shared source of truth for the branch/workspace selector. Backed by tRPC's
 * query cache (keyed by projectId), so the titlebar selector and the review
 * panel read the same data and mutations invalidate both. The branch indicator
 * reflects the server-stored project workspace selection; callers may pass a
 * review-time override map to reflect a locally-chosen worktree in the panel.
 */
export function useProjectWorktreeSelection(projectId: string) {
  const utils = trpc.useUtils();
  const { worktrees, repositories } = useWorktreeQuery(projectId);
  const [selectedRepositoryPath, setSelectedRepositoryPath] = useState('');

  const fallbackSelection = useMemo<WorkspaceSelection | null>(() => {
    if (!repositories.length) return null;
    const members = repositories.flatMap((repository) => {
      const member = repository.worktrees.find((worktree) => worktree.isMain) ?? repository.worktrees[0];
      return member ? [toWorkspaceSelectionInput(member)] : [];
    });
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [repositories]);

  const selection = useMemo<WorkspaceSelection | null>(() => {
    if (!repositories.length) return null;
    const storedMembers = worktrees.data?.selection?.members ?? [];
    const members = repositories
      .map(
        (repository) =>
          storedMembers.find((member) => member.repositoryPath === repository.repositoryPath) ??
          fallbackSelection?.members.find((member) => member.repositoryPath === repository.repositoryPath),
      )
      .filter((member): member is NonNullable<typeof member> => Boolean(member));
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [fallbackSelection, repositories, worktrees.data?.selection?.members]);

  const setProjectWorkspace = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: async () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });
  const createWorktreeMutation = trpc.worktreeRouter.createProjectWorktree.useMutation({
    onSuccess: async () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });
  const deleteWorktreeMutation = trpc.worktreeRouter.deleteProjectWorktree.useMutation({
    onSuccess: async () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });

  const actionsDisabled = setProjectWorkspace.isPending || createWorktreeMutation.isPending || deleteWorktreeMutation.isPending;

  const resolveActiveRepository = useCallback(
    () => repositories.find((repository) => repository.repositoryPath === selectedRepositoryPath) ?? repositories[0] ?? null,
    [repositories, selectedRepositoryPath],
  );

  const resolveActiveMember = useCallback(
    (reviewWorktreePaths?: Record<string, string>) => {
      const activeRepository = resolveActiveRepository();
      if (!activeRepository) return null;
      const targetPath =
        reviewWorktreePaths?.[activeRepository.repositoryPath] ??
        selection?.members.find((candidate) => candidate.repositoryPath === activeRepository.repositoryPath)?.worktreePath;
      return activeRepository.worktrees.find((member) => member.worktreePath === targetPath) ?? activeRepository.worktrees[0] ?? null;
    },
    [resolveActiveRepository, selection],
  );

  const onActivateWorkspace = useCallback(
    (worktree: WorktreeDescriptor, onLocalSelect?: (repositoryPath: string, worktreePath: string) => void) => {
      const next = selectProjectWorkspace(selection ?? fallbackSelection, repositories, worktree);
      if (!next) return;
      setProjectWorkspace.mutate({ projectId, selection: next }, { onSuccess: () => onLocalSelect?.(worktree.repositoryPath, worktree.worktreePath) });
    },
    [selection, fallbackSelection, repositories, projectId, setProjectWorkspace],
  );

  const onCreateWorktree = useCallback(
    (repositoryPath: string, branch: string, onCreated?: (repositoryPath: string, worktreePath: string) => void) => {
      createWorktreeMutation.mutate(
        { projectId, repositoryPath, baseBranch: branch, branchName: branch },
        { onSuccess: (created) => onCreated?.(created.repositoryPath, created.worktreePath) },
      );
    },
    [createWorktreeMutation, projectId],
  );

  const onDeleteWorktree = useCallback(
    (worktree: WorktreeDescriptor, onDeleted?: (repositoryPath: string, worktreePath: string) => void) => {
      if (!window.confirm(uiText('projects.confirm.delete.worktree.and.branch.d5e2f8', { value0: worktree.branch || worktree.worktreePath }))) return;
      deleteWorktreeMutation.mutate(
        { projectId, repositoryPath: worktree.repositoryPath, worktreePath: worktree.worktreePath, deleteBranch: true },
        { onSuccess: () => onDeleted?.(worktree.repositoryPath, worktree.worktreePath) },
      );
    },
    [deleteWorktreeMutation, projectId],
  );

  return {
    worktrees,
    repositories,
    selection,
    fallbackSelection,
    selectedRepositoryPath,
    setSelectedRepositoryPath,
    hasMultipleRepositories: repositories.length > 1,
    actionsDisabled,
    isLoading: worktrees.isLoading,
    error: (worktrees.error ?? setProjectWorkspace.error ?? createWorktreeMutation.error ?? deleteWorktreeMutation.error) as Error | null,
    setProjectWorkspace,
    createWorktreeMutation,
    deleteWorktreeMutation,
    resolveActiveRepository,
    resolveActiveMember,
    onSelectRepository: setSelectedRepositoryPath,
    onActivateWorkspace,
    onCreateWorktree,
    onDeleteWorktree,
  };
}
