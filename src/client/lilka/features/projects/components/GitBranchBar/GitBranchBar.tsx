import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { trpc } from '@/client/lilka/service';
import { useWorkspaceRootEvents } from '../../hooks/useWorkspaceRootEvents';
import { readProjectActiveGitRepo, writeProjectActiveGitRepo } from './projectGitBarStorage';
import { resolveActiveGitRepository } from './resolveActiveGitRepository';
import { readActiveWorkspaceRoot, writeActiveWorkspaceRoot } from './workspaceRootStorage';

export function GitBranchBar({ projectId }: { projectId: string }) {
  const utils = trpc.useUtils();
  const project = trpc.projectRouter.queryProjectById.useQuery({ id: projectId }, { staleTime: 30_000 }).data;
  const [repositoryPath, setRepositoryPath] = useState<string | null>(null);
  const [rootId, setRootId] = useState<string | null>(null);
  const [newBranch, setNewBranch] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gitEnabled = Boolean(
    project?.localFolderPath && project.workspaceKind !== 'home' && project.workspaceKind !== 'unconfigured' && project.gitRepositories?.length,
  );
  useWorkspaceRootEvents(projectId, gitEnabled);
  const overview = trpc.gitStatusRouter.queryProjectGitOverview.useQuery({ projectId }, { enabled: gitEnabled, refetchInterval: 30_000 });
  const roots = trpc.workspaceLineageRouter.queryWorkspaceRoots.useQuery({ projectId }, { enabled: gitEnabled, refetchInterval: 10_000 });

  useEffect(() => {
    if (!project?.gitRepositories?.length || !overview.data?.repositories.length) return;
    const resolved = resolveActiveGitRepository(readProjectActiveGitRepo(projectId), project.gitRepositories, overview.data.repositories);
    setRepositoryPath(resolved.path);
    writeProjectActiveGitRepo(projectId, resolved.path);
  }, [overview.data?.repositories, project?.gitRepositories, projectId]);

  const repositoryRoots = useMemo(() => roots.data?.filter((root) => root.repositoryPath === repositoryPath) ?? [], [repositoryPath, roots.data]);
  useEffect(() => {
    if (!repositoryPath || !repositoryRoots.length) return;
    const stored = readActiveWorkspaceRoot(projectId, repositoryPath);
    const selected = repositoryRoots.find((root) => root.id === stored) ?? repositoryRoots[0];
    setRootId(selected.id);
    writeActiveWorkspaceRoot(projectId, repositoryPath, selected.id);
  }, [projectId, repositoryPath, repositoryRoots]);

  const activeRoot = repositoryRoots.find((root) => root.id === rootId) ?? null;
  const sourceRoot = activeRoot?.sourceRootId ? (repositoryRoots.find((root) => root.id === activeRoot.sourceRootId) ?? null) : null;
  const promotions = trpc.workspaceLineageRouter.queryWorkspaceRootPromotions.useQuery(
    { rootId: activeRoot?.id ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(activeRoot), refetchInterval: 3_000 },
  );
  const latestPromotion = promotions.data?.[0] ?? null;
  const reconciliations = trpc.workspaceLineageRouter.queryWorkspaceReconciliations.useQuery({ projectId }, { enabled: gitEnabled, refetchInterval: 2_000 });
  const failedPromotionResolution = reconciliations.data?.find(
    (request) => request.promotionId === latestPromotion?.id && request.status === 'failed' && request.attempt >= 2,
  );
  const createRoot = trpc.workspaceLineageRouter.createFeatureWorkspaceRoot.useMutation({
    onSuccess: async (root) => {
      setCreating(false);
      setNewBranch('');
      setError(null);
      setRootId(root.id);
      if (repositoryPath) writeActiveWorkspaceRoot(projectId, repositoryPath, root.id);
      await utils.workspaceLineageRouter.queryWorkspaceRoots.invalidate({ projectId });
    },
    onError: (cause) => setError(cause.message),
  });
  const publishRoot = trpc.workspaceLineageRouter.publishWorkspaceRoot.useMutation({
    onSuccess: async () => {
      setError(null);
      await utils.workspaceLineageRouter.queryWorkspaceRoots.invalidate({ projectId });
    },
    onError: (cause) => setError(cause.message),
  });
  const closeRoot = trpc.workspaceLineageRouter.closeWorkspaceRoot.useMutation({
    onSuccess: async () => {
      setError(null);
      setRootId(null);
      await utils.workspaceLineageRouter.queryWorkspaceRoots.invalidate({ projectId });
    },
    onError: (cause) => setError(cause.message),
  });
  const promoteRoot = trpc.workspaceLineageRouter.promoteWorkspaceRoot.useMutation({
    onSuccess: async () => {
      setError(null);
      await Promise.all([
        utils.workspaceLineageRouter.queryWorkspaceRoots.invalidate({ projectId }),
        activeRoot ? utils.workspaceLineageRouter.queryWorkspaceRootPromotions.invalidate({ rootId: activeRoot.id }) : Promise.resolve(),
      ]);
    },
    onError: (cause) => setError(cause.message),
  });
  const retryPromotion = trpc.workspaceLineageRouter.retryWorkspaceRootPromotion.useMutation({
    onSuccess: async () => {
      setError(null);
      if (activeRoot) await utils.workspaceLineageRouter.queryWorkspaceRootPromotions.invalidate({ rootId: activeRoot.id });
    },
    onError: (cause) => setError(cause.message),
  });
  const resolvePromotion = trpc.workspaceLineageRouter.completeWorkspaceRootPromotion.useMutation({
    onSuccess: async () => {
      setError(null);
      if (activeRoot) await utils.workspaceLineageRouter.queryWorkspaceRootPromotions.invalidate({ rootId: activeRoot.id });
    },
    onError: (cause) => setError(cause.message),
  });

  if (!gitEnabled || !repositoryPath) return null;
  return (
    <div
      className="lk-electron-bottombar__git-bar"
      role="toolbar"
      aria-label="Worktrees originais gerenciadas"
      title={error ?? activeRoot?.syncError ?? undefined}
    >
      <div className={`lk-electron-bottombar__git-shell${error ? ' lk-electron-bottombar__git-shell--error' : ''}`}>
        {(project?.gitRepositories?.length ?? 0) > 1 ? (
          <select
            className="lk-electron-bottombar__git-repo-select"
            value={repositoryPath}
            onChange={(event) => {
              setRepositoryPath(event.target.value);
              writeProjectActiveGitRepo(projectId, event.target.value);
            }}
            aria-label="Repositório"
          >
            {overview.data?.repositories.map((repo) => (
              <option key={repo.path} value={repo.path}>
                {repo.name}
              </option>
            ))}
          </select>
        ) : null}
        <Icon name="Branch" size="sm" style={{ marginLeft: 8, color: 'var(--lk-fg-4)' }} />
        {repositoryRoots.length ? (
          <select
            className="lk-electron-bottombar__git-repo-select"
            value={activeRoot?.id ?? ''}
            onChange={(event) => {
              setRootId(event.target.value);
              writeActiveWorkspaceRoot(projectId, repositoryPath, event.target.value);
            }}
            aria-label="Worktree original"
          >
            {repositoryRoots.map((root) => (
              <option key={root.id} value={root.id}>
                {root.branch} · {root.status}
              </option>
            ))}
          </select>
        ) : (
          <span style={{ padding: '0 8px', fontSize: 11 }}>A raiz será criada na primeira atuação</span>
        )}
        <Tooltip label="Nova branch em uma worktree original separada">
          <button
            type="button"
            className="lk-electron-bottombar__git-action"
            disabled={!activeRoot || createRoot.isPending}
            onClick={() => setCreating((value) => !value)}
          >
            <Icon name="Plus" size="sm" />
          </button>
        </Tooltip>
        <Tooltip label="Publicar a branch da raiz selecionada">
          <button
            type="button"
            className="lk-electron-bottombar__git-action"
            disabled={!activeRoot || activeRoot.status !== 'active' || publishRoot.isPending}
            onClick={() => activeRoot && publishRoot.mutate({ rootId: activeRoot.id })}
          >
            <Icon name="ArrowUp" size="sm" />
          </button>
        </Tooltip>
        {activeRoot?.kind === 'managed_worktree' ? (
          <Tooltip label="Encerrar esta worktree original quando não houver trabalhos ativos">
            <button
              type="button"
              className="lk-electron-bottombar__git-action"
              disabled={closeRoot.isPending || activeRoot.status !== 'active'}
              onClick={() => closeRoot.mutate({ rootId: activeRoot.id })}
              aria-label={`Encerrar worktree original ${activeRoot.branch}`}
            >
              <Icon name="Trash" size="sm" />
            </button>
          </Tooltip>
        ) : null}
        {activeRoot?.sourceRootId ? (
          <Tooltip
            label={
              latestPromotion?.status === 'conflicted'
                ? `Conflito ao promover para ${sourceRoot?.branch ?? 'a origem'}; repetir a reconciliação`
                : `Promover ${activeRoot.branch} para ${sourceRoot?.branch ?? 'a branch de origem'}`
            }
          >
            <button
              type="button"
              className="lk-electron-bottombar__git-action"
              disabled={
                activeRoot.status !== 'active' ||
                promoteRoot.isPending ||
                retryPromotion.isPending ||
                latestPromotion?.status === 'conflicted' ||
                Boolean(latestPromotion && !['completed', 'failed', 'conflicted', 'cancelled'].includes(latestPromotion.status))
              }
              onClick={() => {
                if (latestPromotion?.status === 'failed') {
                  retryPromotion.mutate({ promotionId: latestPromotion.id });
                } else if (latestPromotion?.status !== 'conflicted') {
                  promoteRoot.mutate({ rootId: activeRoot.id });
                }
              }}
              aria-label={`Promover para ${sourceRoot?.branch ?? 'origem'}`}
            >
              <Icon name="Branch" size="sm" />
            </button>
          </Tooltip>
        ) : null}
        {latestPromotion?.status === 'conflicted' && failedPromotionResolution ? (
          <div style={{ display: 'flex', gap: 4, paddingInline: 4 }}>
            <button
              type="button"
              className="lk-electron-bottombar__git-action"
              disabled={resolvePromotion.isPending}
              onClick={() => resolvePromotion.mutate({ promotionId: latestPromotion.id, strategy: 'prefer_integrated' })}
              title="Resolver explicitamente mantendo o estado já integrado"
            >
              Manter origem
            </button>
            <button
              type="button"
              className="lk-electron-bottombar__git-action"
              disabled={resolvePromotion.isPending}
              onClick={() => resolvePromotion.mutate({ promotionId: latestPromotion.id, strategy: 'prefer_current' })}
              title="Resolver explicitamente preferindo a feature atual"
            >
              Manter feature
            </button>
          </div>
        ) : null}
        {latestPromotion && !['completed', 'cancelled'].includes(latestPromotion.status) ? (
          <span style={{ padding: '0 6px', fontSize: 10, color: latestPromotion.status === 'conflicted' ? 'var(--lk-error)' : 'var(--lk-fg-4)' }}>
            {latestPromotion.status === 'conflicted' ? 'Conflito na origem' : latestPromotion.status.replaceAll('_', ' ')}
          </span>
        ) : null}
        {creating && activeRoot ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (newBranch.trim())
                createRoot.mutate({ projectId, sourceRootId: activeRoot.id, repositoryId: activeRoot.repositoryId, branch: newBranch.trim() });
            }}
            style={{ display: 'flex', gap: 4, padding: 3 }}
          >
            <input
              value={newBranch}
              onChange={(event) => setNewBranch(event.target.value)}
              placeholder="feature/minha-branch"
              style={{ width: 150, background: 'var(--lk-bg)', color: 'var(--lk-fg)', border: '1px solid var(--lk-border)', borderRadius: 4 }}
            />
            <button type="submit" disabled={!newBranch.trim()}>
              Criar
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
