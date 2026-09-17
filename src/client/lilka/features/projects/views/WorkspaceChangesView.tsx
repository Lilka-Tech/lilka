import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import type { UUID } from '@/server/shared/types/uuid';
import { BrokerReviewWorkspace } from './BrokerReviewWorkspace';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { WorkspaceChangesBar } from './WorkspaceChangesBar';
import { selectProjectWorkspace, toWorkspaceSelectionInput } from './workspace-selection-input';

export function WorkspaceChangesView({ projectId, showChangesOption = true }: { projectId: string; showChangesOption?: boolean }) {
  const utils = trpc.useUtils();
  const { scope } = useActiveProject();
  const [searchParams] = useSearchParams();
  const activeConversationId = searchParams.get('conversation');
  const projectFolderPath = scope?.project.localFolderPath ?? '';
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId });
  const importedLineages = trpc.worktreeRouter.listImportedLineages.useQuery({ projectId });
  const [importedLineageRef, setImportedLineageRef] = useState('');
  const openImportedLineage = trpc.worktreeRouter.openImportedLineage.useMutation({
    onSuccess: async (opened) => {
      setReviewWorktreePaths(Object.fromEntries(opened.members.map((member) => [member.repositoryPath, member.worktreePath])));
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
    },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setImportedLineageRef('');
  }, [projectId]);
  const repositories = worktrees.data?.repositories ?? [];
  const [selectedRepositoryPath, setSelectedRepositoryPath] = useState('');
  const [reviewWorktreePaths, setReviewWorktreePaths] = useState<Record<string, string>>({});
  const [reviewSessions, setReviewSessions] = useState<Array<{ key: string; rootPath: string; repositoryPath: string; selection: WorkspaceSelection }>>([]);
  const [auxiliaryView, setAuxiliaryView] = useState<ReviewAuxiliaryView>(showChangesOption ? 'changes' : 'files');
  const hasMultipleRepositories = repositories.length > 1;
  const fallbackSelection = useMemo(() => {
    if (!repositories.length) return null;
    const members = repositories.flatMap((repository) => {
      const member = repository.worktrees.find((worktree) => worktree.isMain) ?? repository.worktrees[0];
      return member ? [toWorkspaceSelectionInput(member)] : [];
    });
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [repositories]);
  const selection = useMemo(() => {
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
  const activeRepository = repositories.find((repository) => repository.repositoryPath === selectedRepositoryPath) ?? repositories[0] ?? null;
  const activeMember = activeRepository
    ? (activeRepository.worktrees.find(
        (member) =>
          member.worktreePath ===
          (reviewWorktreePaths[activeRepository.repositoryPath] ??
            selection?.members.find((candidate) => candidate.repositoryPath === activeRepository.repositoryPath)?.worktreePath),
      ) ??
      activeRepository.worktrees[0] ??
      null)
    : null;
  const reviewSelection = useMemo(
    () =>
      selection && activeMember
        ? {
            version: 1 as const,
            members: selection.members.map((member) =>
              toWorkspaceSelectionInput(member.repositoryPath === activeMember.repositoryPath ? activeMember : member),
            ),
          }
        : selection,
    [activeMember, selection],
  );
  const changes = trpc.worktreeRouter.queryWorkspaceChanges.useQuery(
    { projectId, selection: reviewSelection ?? { version: 1, members: [] }, repositoryPath: activeRepository?.repositoryPath },
    { enabled: Boolean(reviewSelection?.members.length && activeRepository) },
  );
  const visibleChanges = (changes.data?.changes ?? []).filter(
    (change) => change.repositoryId === activeRepository?.repositoryPath || change.repositoryRelativePath === activeRepository?.repositoryRelativePath,
  );

  // Replace the previous polling (worktrees 15s / changes 10s) with filesystem-driven
  // invalidation. A short debounce coalesces bursts of file events into a single refetch.
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleWorkspaceRefresh = useCallback(() => {
    if (invalidateTimerRef.current) clearTimeout(invalidateTimerRef.current);
    invalidateTimerRef.current = setTimeout(() => {
      invalidateTimerRef.current = null;
      void utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
      void utils.worktreeRouter.queryWorkspaceChanges.invalidate();
    }, 250);
  }, [projectId, utils]);
  useEffect(() => {
    return () => {
      if (invalidateTimerRef.current) clearTimeout(invalidateTimerRef.current);
    };
  }, []);
  // The project root can contain nested repositories and files at any depth; git-status
  // changes come from nested writes under .git/ (index, refs, …). A recursive watch is
  // required so those nested events reach the debounced invalidation. The watcher adapter
  // is built on native fs.watch precisely to make recursive watching cheap and EMFILE-safe.
  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectFolderPath, recursive: true, projectRoot: projectFolderPath },
    {
      enabled: Boolean(projectFolderPath),
      onData: () => scheduleWorkspaceRefresh(),
    },
  );

  const activeSession = useMemo(
    () =>
      activeMember && reviewSelection
        ? {
            key: `${activeMember.repositoryPath}:${activeMember.worktreePath}`,
            rootPath: activeMember.worktreePath,
            repositoryPath: activeMember.repositoryPath,
            selection: reviewSelection,
          }
        : null,
    [activeMember, reviewSelection],
  );

  useEffect(() => {
    if (!showChangesOption && auxiliaryView === 'changes') setAuxiliaryView('files');
  }, [auxiliaryView, showChangesOption]);

  useEffect(() => {
    if (!activeConversationId && auxiliaryView === 'sidechats') setAuxiliaryView('files');
  }, [activeConversationId, auxiliaryView]);

  const parentConversationQuery = trpc.conversationRouter.queryConversationById.useQuery(
    { id: (activeConversationId ?? '') as UUID },
    { enabled: Boolean(activeConversationId) },
  );
  const parentAgentId = useMemo(() => {
    const targetId = (parentConversationQuery.data as { targetId?: unknown } | undefined)?.targetId;
    return typeof targetId === 'string' ? targetId : null;
  }, [parentConversationQuery.data]);

  useEffect(() => {
    if (!activeSession) return;
    setReviewSessions((current) => {
      const existing = current.find((session) => session.key === activeSession.key);
      if (existing) {
        if (existing.selection === activeSession.selection) return current;
        return current.map((session) => (session.key === activeSession.key ? activeSession : session));
      }
      return [...current, activeSession];
    });
  }, [activeSession]);

  const renderedSessions = activeSession ? [...reviewSessions.filter((session) => session.key !== activeSession.key), activeSession] : reviewSessions;

  const choose = (repositoryPath: string, worktreePath: string) => {
    setReviewWorktreePaths((current) => ({ ...current, [repositoryPath]: worktreePath }));
  };
  const setProjectWorkspace = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: async () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });
  const createWorktree = trpc.worktreeRouter.createProjectWorktree.useMutation({
    onSuccess: async (created) => {
      setReviewWorktreePaths((current) => ({ ...current, [created.repositoryPath]: created.worktreePath }));
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
    },
  });
  const deleteWorktree = trpc.worktreeRouter.deleteProjectWorktree.useMutation({
    onSuccess: async (deleted) => {
      setReviewWorktreePaths((current) => {
        if (current[deleted.repositoryPath] !== deleted.worktreePath) return current;
        const next = { ...current };
        delete next[deleted.repositoryPath];
        return next;
      });
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
    },
  });
  const navigateToFilesRootRef = useRef<(() => void) | null>(null);
  const [filesToolbarPortalTarget, setFilesToolbarPortalTarget] = useState<HTMLDivElement | null>(null);
  const handleFilesToolbarSlotRef = useCallback((node: HTMLDivElement | null) => {
    setFilesToolbarPortalTarget(node);
  }, []);

  return (
    <aside
      style={{
        flex: 1,
        width: '100%',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        borderRight: '1px solid var(--lk-border)',
        background: 'var(--lk-bg-2)',
      }}
      aria-label={uiText('projects.workspace.review.4e8dfc')}
    >
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        {renderedSessions.map((session) => {
          const isActive = session.key === activeSession?.key;
          return (
            <BrokerReviewWorkspace
              key={session.key}
              active={isActive}
              projectId={projectId}
              sessionKey={session.key}
              projectFolderPath={projectFolderPath}
              rootPath={session.rootPath}
              repositoryPath={session.repositoryPath}
              repositories={repositories}
              selection={isActive && activeSession ? activeSession.selection : session.selection}
              changes={isActive ? visibleChanges : []}
              isLoading={isActive && (worktrees.isLoading || changes.isLoading)}
              error={
                isActive
                  ? ((worktrees.error ??
                      changes.error ??
                      setProjectWorkspace.error ??
                      createWorktree.error ??
                      deleteWorktree.error ??
                      openImportedLineage.error ??
                      importedLineages.error) as Error | null)
                  : null
              }
              auxiliaryView={auxiliaryView}
              onAuxiliaryViewChange={setAuxiliaryView}
              parentConversationId={isActive ? activeConversationId : null}
              parentAgentId={isActive ? parentAgentId : null}
              onRefreshChanges={() => void changes.refetch()}
              onRegisterNavigateToFilesRoot={(handler) => {
                if (isActive) navigateToFilesRootRef.current = handler;
              }}
              filesToolbarPortalTarget={isActive ? filesToolbarPortalTarget : null}
              onSendLineComment={(comment) => {
                window.dispatchEvent(new CustomEvent('lilka:work:add-review-to-chat', { detail: comment }));
              }}
            />
          );
        })}
      </div>
      {importedLineages.data?.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 8px', borderTop: '1px solid var(--lk-border)', alignItems: 'center' }}>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('components.shared.workspace.32abb4')}
            value={importedLineageRef}
            onChange={(event) => setImportedLineageRef(event.target.value)}
            style={{
              flex: '1 1 160px',
              minWidth: 0,
              height: 28,
              background: 'var(--lk-bg-2)',
              color: 'var(--lk-fg)',
              border: '1px solid var(--lk-border)',
              borderRadius: 4,
            }}
          >
            <option value="">{uiText('components.shared.workspaces.e3dde4')}</option>
            {importedLineages.data.map((item) => (
              <option key={item.ref} value={item.ref} disabled={!item.reviewed}>
                {item.repositoryRelativePath} · {item.destinationBranch} · {item.headSha.slice(0, 8)}
                {item.reviewed ? '' : uiText('projects.review.pending.4e4e2a')}
              </option>
            ))}
          </select>
          <button
            className="lk-btn lk-ghost"
            type="button"
            disabled={!importedLineages.data.some((item) => item.ref === importedLineageRef && item.reviewed) || openImportedLineage.isPending}
            onClick={() => openImportedLineage.mutate({ projectId, lineageRef: importedLineageRef })}
          >
            {openImportedLineage.isPending ? uiText('components.opening.a46e25') : uiText('projects.open.workspace.e90243')}
          </button>
        </div>
      ) : null}
      <div className="lk-worktree-bar-band">
        <WorkspaceChangesBar
          hideSelectors
          repositories={repositories}
          activeRepository={activeRepository}
          activeMember={activeMember}
          showRepositoryPicker={hasMultipleRepositories}
          actionsDisabled={setProjectWorkspace.isPending || createWorktree.isPending || deleteWorktree.isPending}
          onSelectRepository={setSelectedRepositoryPath}
          onSelectWorktree={choose}
          onActivateWorkspace={(worktree) => {
            const next = selectProjectWorkspace(selection ?? fallbackSelection, repositories, worktree);
            if (!next) return;
            setProjectWorkspace.mutate(
              { projectId, selection: next },
              {
                onSuccess: () => {
                  setReviewWorktreePaths((current) => ({ ...current, [worktree.repositoryPath]: worktree.worktreePath }));
                },
              },
            );
          }}
          onCreateWorktree={(repositoryPath, branch) => createWorktree.mutate({ projectId, repositoryPath, baseBranch: branch, branchName: branch })}
          onDeleteWorktree={(worktree) => {
            if (!window.confirm(uiText('projects.confirm.delete.worktree.and.branch.d5e2f8', { value0: worktree.branch || worktree.worktreePath }))) return;
            deleteWorktree.mutate({ projectId, repositoryPath: worktree.repositoryPath, worktreePath: worktree.worktreePath, deleteBranch: true });
          }}
          trailingToolbar={
            <ReviewPanelViewToggle
              view={auxiliaryView}
              onViewChange={(view) => setAuxiliaryView(view)}
              showChangesOption={showChangesOption}
              showSideChatsOption={Boolean(activeConversationId)}
              onSideChatsClick={() => setAuxiliaryView('sidechats')}
              filesToolbarSlotRef={handleFilesToolbarSlotRef}
              onNavigateToFilesRoot={() => navigateToFilesRootRef.current?.()}
              expandToFill
            />
          }
        />
      </div>
    </aside>
  );
}
