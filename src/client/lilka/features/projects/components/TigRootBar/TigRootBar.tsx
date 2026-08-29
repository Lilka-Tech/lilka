import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useActiveProjectWork } from '@/client/lilka/features/projects/contexts/ActiveProjectWorkContext';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { trpc } from '@/client/lilka/service';

const preferenceKey = (projectId: string) => `lilka:tig:active-root:${projectId}`;
const repositoryPreferenceKey = (projectId: string) => `lilka:tig:active-repository:${projectId}`;

export function TigRootBar({ projectId, activeTab, hasGitRepositories }: { projectId: string; activeTab: ProjectWorkspaceTab; hasGitRepositories: boolean }) {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(preferenceKey(projectId)));
  const [openPanel, setOpenPanel] = useState<'tig' | 'git' | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [creatingRoot, setCreatingRoot] = useState(false);
  const [newRootName, setNewRootName] = useState('');
  const [commitMessages, setCommitMessages] = useState<Record<string, string>>({});
  const [activeRepositoryId, setActiveRepositoryId] = useState<string | null>(() => localStorage.getItem(repositoryPreferenceKey(projectId)));
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const { activeWork } = useActiveProjectWork();
  const { setChatChangesPanelHidden, showCoworkChangesTab } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const roots = trpc.tigRouter.listRoots.useQuery({ projectId }, { enabled: hasGitRepositories, refetchInterval: 10_000 });
  const activeRoot = trpc.tigRouter.getActiveRoot.useQuery({ projectId }, { enabled: hasGitRepositories });
  const setActiveRoot = trpc.tigRouter.setActiveRoot.useMutation();
  const createRoot = trpc.tigRouter.createRoot.useMutation({
    onSuccess: async (root) => {
      await setActiveRoot.mutateAsync({ projectId, rootId: root.id });
      setSelectedId(root.id);
      localStorage.setItem(preferenceKey(projectId), root.id);
      setNewRootName('');
      setCreatingRoot(false);
      setMutationError(null);
      await Promise.all([utils.tigRouter.listRoots.invalidate({ projectId }), utils.tigRouter.getActiveRoot.invalidate({ projectId })]);
    },
    onError: (error) => setMutationError(error.message),
  });
  const selected = useMemo(() => roots.data?.find((root) => root.id === selectedId) ?? roots.data?.[0] ?? null, [roots.data, selectedId]);
  const status = trpc.tigRouter.getRootStatus.useQuery(
    { id: selected?.id ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: hasGitRepositories && Boolean(selected), refetchInterval: 5_000 },
  );
  const hasActiveWork = Boolean(activeWork?.conversationId || activeWork?.taskId);
  const ownerScope = trpc.changeScopeRouter.queryOwnerChangeScope.useQuery(
    activeWork?.taskId ? { projectId, taskId: activeWork.taskId } : { projectId, conversationId: activeWork?.conversationId ?? 'inactive' },
    { enabled: hasActiveWork, staleTime: 1_000 },
  );
  const scopeId = ownerScope.data?.id ?? null;
  const gitRootId = ownerScope.data?.tigRootId ?? selected?.id ?? null;
  const gitContext = trpc.tigRouter.getGitContext.useQuery(
    { rootId: gitRootId ?? 'inactive', scopeId },
    { enabled: hasGitRepositories && Boolean(gitRootId), refetchInterval: openPanel ? 3_000 : 10_000 },
  );
  const switchBase = trpc.tigRouter.switchScopeGitBase.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      await Promise.all([
        utils.tigRouter.getGitContext.invalidate(),
        utils.changeScopeRouter.queryOwnerChangeScope.invalidate(),
        scopeId ? utils.changeScopeRouter.queryChangeScopeDiff.invalidate({ scopeId }) : Promise.resolve(),
      ]);
    },
    onError: (error) => setMutationError(error.message),
  });
  const setRootBase = trpc.tigRouter.setRootGitBase.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      await utils.tigRouter.getGitContext.invalidate();
    },
    onError: (error) => setMutationError(error.message),
  });
  const gitAction = trpc.tigRouter.runScopeGitAction.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      await Promise.all([
        utils.tigRouter.getGitContext.invalidate(),
        scopeId ? utils.changeScopeRouter.queryChangeScopeDiff.invalidate({ scopeId }) : Promise.resolve(),
      ]);
    },
    onError: (error) => setMutationError(error.message),
  });

  useEffect(() => {
    if (activeRoot.data?.id) setSelectedId(activeRoot.data.id);
  }, [activeRoot.data?.id]);

  useEffect(() => {
    if (!selected) return;
    setSelectedId(selected.id);
    localStorage.setItem(preferenceKey(projectId), selected.id);
  }, [projectId, selected]);

  const repositories = gitContext.data?.repositories ?? [];
  const activeRepository = repositories.find((repository) => repository.repositoryId === activeRepositoryId) ?? repositories[0] ?? null;
  useEffect(() => {
    if (!activeRepository) return;
    if (activeRepository.repositoryId !== activeRepositoryId) setActiveRepositoryId(activeRepository.repositoryId);
    localStorage.setItem(repositoryPreferenceKey(projectId), activeRepository.repositoryId);
  }, [activeRepository, activeRepositoryId, projectId]);

  if (!hasGitRepositories) {
    return (
      <div className="lk-electron-bottombar__tig-bar">
        <button
          type="button"
          className="lk-electron-bottombar__no-git"
          onClick={() => navigate(`/projects/${projectId}/harness/settings/general`)}
          title="Escolha uma pasta com um ou mais repositórios Git"
        >
          <Icon name="FolderOpen" size="sm" />
          <strong>Projeto sem Git</strong>
          <span>Configurar pasta…</span>
        </button>
      </div>
    );
  }

  if (roots.isLoading)
    return (
      <div className="lk-electron-bottombar__tig-bar" role="status" aria-label="TIG">
        <div className="lk-electron-bottombar__tig-shell">
          <span className="lk-electron-bottombar__tig-empty">TIG · preparando linha</span>
        </div>
      </div>
    );
  if (!selected) return null;
  const state = status.data?.root.status ?? selected.status;
  const activeScopes = status.data?.activeScopes ?? 0;
  const gitLabel = gitContext.isError
    ? 'indisponível'
    : repositories.length === 0
      ? 'sem repositório'
      : activeRepository
        ? `${activeRepository.name} / ${activeRepository.baseBranch ?? activeRepository.currentBranch ?? 'sem base'}`
        : 'sem repositório';

  const openChanges = () => {
    setOpenPanel(null);
    if (activeTab === 'code') showCoworkChangesTab();
    else setChatChangesPanelHidden(false);
  };

  if (!gitContext.isLoading && !gitContext.isError && repositories.length === 0) {
    return (
      <div className="lk-electron-bottombar__tig-bar">
        <button
          type="button"
          className="lk-electron-bottombar__no-git"
          onClick={() => navigate(`/projects/${projectId}/harness/settings/general`)}
          title="Escolha uma pasta com um ou mais repositórios Git"
        >
          <Icon name="FolderOpen" size="sm" />
          <strong>Projeto sem Git</strong>
          <span>Configurar pasta…</span>
        </button>
      </div>
    );
  }

  return (
    <div className="lk-electron-bottombar__tig-bar" role="toolbar" aria-label="TIG e Git do trabalho atual">
      <div className={`lk-electron-bottombar__tig-shell${state === 'failed' || state === 'conflicted' ? ' lk-electron-bottombar__tig-shell--error' : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          className="lk-electron-bottombar__context-trigger"
          onClick={() => setOpenPanel((value) => (value === 'tig' ? null : 'tig'))}
          aria-haspopup="dialog"
          aria-expanded={openPanel === 'tig'}
          aria-label={`Linha TIG: ${selected.name}. Abrir informações e configurações`}
        >
          <Icon name="Layers" size="sm" className="lk-electron-bottombar__tig-root-icon" />
          <span className="lk-electron-bottombar__tig-label">Linha TIG</span>
          <strong>{selected.name}</strong>
          <span className="lk-electron-bottombar__context-meta">
            {activeScopes} escopo{activeScopes === 1 ? '' : 's'}
          </span>
          <Icon name="Chev" size="sm" className="lk-electron-bottombar__context-chevron" />
        </button>
        <span className="lk-electron-bottombar__tig-sep" aria-hidden="true" />
        <button
          type="button"
          className="lk-electron-bottombar__context-trigger lk-electron-bottombar__context-trigger--git"
          onClick={() => setOpenPanel((value) => (value === 'git' ? null : 'git'))}
          aria-haspopup="dialog"
          aria-expanded={openPanel === 'git'}
          aria-label={`Base Git: ${gitLabel}. Abrir gerenciamento Git`}
        >
          <Icon name="Branch" size="sm" className="lk-electron-bottombar__tig-root-icon" />
          <span className="lk-electron-bottombar__tig-label">Base Git</span>
          <strong>{gitLabel}</strong>
          {!scopeId && <span className="lk-electron-bottombar__context-meta">para nova conversa</span>}
          <Icon name="Chev" size="sm" className="lk-electron-bottombar__context-chevron" />
        </button>
      </div>

      {openPanel &&
        createPortal(
          <>
            <button type="button" className="lk-tig-context-popover__backdrop" aria-label="Fechar painel" onClick={() => setOpenPanel(null)} />
            <section className="lk-tig-context-popover" role="dialog" aria-label={openPanel === 'tig' ? 'Linha TIG' : 'Gerenciar base Git'}>
              <header>
                <div>
                  <strong>{openPanel === 'tig' ? 'Linha TIG' : 'Base Git do trabalho'}</strong>
                  <p>
                    {openPanel === 'tig'
                      ? 'Uma linha TIG agrupa trabalhos que devem compartilhar o mesmo destino de integração.'
                      : 'Escolha de qual branch esta conversa ou task deve partir. O Lilka cuida do isolamento técnico.'}
                  </p>
                </div>
                <button type="button" className="lk-icon-btn" aria-label="Fechar" onClick={() => setOpenPanel(null)}>
                  <Icon name="X" size="sm" />
                </button>
              </header>

              {openPanel === 'tig' && (
                <div className="lk-tig-context-popover__section">
                  <div className="lk-tig-context-popover__section-title">
                    <Icon name="Layers" size="sm" />
                    <strong>{selected.name}</strong>
                  </div>
                  <p className="lk-tig-context-popover__explanation">
                    TIG é a alternativa gerenciada do Lilka às worktrees. Cada linha mantém um conjunto independente de trabalhos e o Lilka cuida dos
                    diretórios, checkpoints e integração. Crie outra linha quando uma entrega não deve se misturar com os demais trabalhos do projeto.
                  </p>
                  <label>
                    <span>Linha usada por novos trabalhos</span>
                    <select
                      value={selected.id}
                      onChange={(event) => {
                        const rootId = event.target.value;
                        setSelectedId(rootId);
                        localStorage.setItem(preferenceKey(projectId), rootId);
                        setActiveRoot.mutate({ projectId, rootId });
                      }}
                      aria-label="Linha de trabalho TIG"
                    >
                      {roots.data?.map((root) => (
                        <option key={root.id} value={root.id}>
                          {root.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {creatingRoot ? (
                    <form
                      className="lk-tig-context-popover__create"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!newRootName.trim()) return;
                        setMutationError(null);
                        createRoot.mutate({ projectId, name: newRootName, sourceRootId: selected.id });
                      }}
                    >
                      <input
                        value={newRootName}
                        onChange={(event) => setNewRootName(event.target.value)}
                        placeholder="Nome da nova linha"
                        aria-label="Nome da nova linha TIG"
                      />
                      <button type="submit" disabled={!newRootName.trim() || createRoot.isPending}>
                        {createRoot.isPending ? 'Criando…' : 'Criar linha'}
                      </button>
                      <button type="button" onClick={() => setCreatingRoot(false)}>
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <button type="button" className="lk-tig-context-popover__primary-action" onClick={() => setCreatingRoot(true)}>
                      <Icon name="Plus" size="sm" /> Nova linha TIG
                    </button>
                  )}
                  <p>
                    {state === 'active'
                      ? `Saudável · ${activeScopes} escopo${activeScopes === 1 ? '' : 's'} ativo${activeScopes === 1 ? '' : 's'}`
                      : `Estado: ${state}`}
                  </p>
                </div>
              )}

              {openPanel === 'git' && (
                <div className="lk-tig-context-popover__section">
                  <div className="lk-tig-context-popover__section-title">
                    <Icon name="Branch" size="sm" />
                    <strong>{scopeId ? 'Gerenciar base desta conversa ou task' : 'Base da próxima conversa'}</strong>
                  </div>
                  {!scopeId && (
                    <div className="lk-tig-context-popover__notice">
                      <strong>Ainda não há um trabalho para alterar.</strong>
                      <p>
                        Ao enviar a primeira mensagem, o Lilka cria a conversa usando esta base. Depois disso, você poderá trocar a branch aqui enquanto o
                        trabalho estiver limpo e parado.
                      </p>
                    </div>
                  )}
                  {repositories.length > 1 && (
                    <label className="lk-tig-context-popover__repository-picker">
                      <span>Repositório</span>
                      <select value={activeRepository?.repositoryId ?? ''} onChange={(event) => setActiveRepositoryId(event.target.value)}>
                        {repositories.map((repository) => (
                          <option key={repository.repositoryId} value={repository.repositoryId}>
                            {repository.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {gitContext.isLoading && <p>Carregando estado Git…</p>}
                  {gitContext.isError && (
                    <p className="lk-tig-context-popover__error" role="alert">
                      Não foi possível carregar o contexto Git. Tente novamente após o Lilka concluir a atualização.
                    </p>
                  )}
                  {!gitContext.isLoading && !gitContext.isError && repositories.length === 0 && <p>Nenhum repositório Git disponível nesta linha.</p>}
                  {repositories
                    .filter((repository) => repository.repositoryId === activeRepository?.repositoryId)
                    .map((repository) => (
                      <div className="lk-tig-context-popover__repository" key={repository.repositoryId}>
                        <div>
                          <strong>{repository.name}</strong>
                          <span>
                            {repository.dirtyCount > 0 ? `${repository.dirtyCount} alteração${repository.dirtyCount === 1 ? '' : 'ões'}` : 'Workspace limpo'}
                          </span>
                        </div>
                        <label>
                          <span>Base Git</span>
                          <select
                            value={repository.baseBranch ?? ''}
                            disabled={(Boolean(scopeId) && !repository.mutable) || switchBase.isPending || setRootBase.isPending}
                            onChange={(event) => {
                              setMutationError(null);
                              if (scopeId) switchBase.mutate({ scopeId, repositoryId: repository.repositoryId, branch: event.target.value });
                              else setRootBase.mutate({ rootId: selected.id, repositoryId: repository.repositoryId, branch: event.target.value });
                            }}
                            aria-label={`Base Git de ${repository.name}`}
                          >
                            {!repository.baseBranch && <option value="">Sem base identificada</option>}
                            {repository.branches.map((branch) => (
                              <option key={branch} value={branch}>
                                {branch}
                              </option>
                            ))}
                          </select>
                        </label>
                        {repository.branches.length < 2 && (
                          <p className="lk-tig-context-popover__hint">
                            Nenhuma outra branch local disponível. Branches remotas e criação de branch ainda não aparecem aqui.
                          </p>
                        )}
                        {scopeId && (
                          <div className="lk-tig-context-popover__git-actions">
                            <div className="lk-tig-context-popover__commit-row">
                              <input
                                value={commitMessages[repository.repositoryId] ?? ''}
                                onChange={(event) => setCommitMessages((current) => ({ ...current, [repository.repositoryId]: event.target.value }))}
                                placeholder="Mensagem do commit"
                                aria-label={`Mensagem do commit em ${repository.name}`}
                              />
                              <button
                                type="button"
                                disabled={repository.dirtyCount === 0 || !commitMessages[repository.repositoryId]?.trim() || gitAction.isPending}
                                onClick={() =>
                                  gitAction.mutate({
                                    scopeId,
                                    repositoryId: repository.repositoryId,
                                    action: 'commit',
                                    message: commitMessages[repository.repositoryId]?.trim(),
                                  })
                                }
                              >
                                Commit
                              </button>
                            </div>
                            <div className="lk-tig-context-popover__remote-actions">
                              <button
                                type="button"
                                disabled={repository.dirtyCount > 0 || !repository.mutable || gitAction.isPending}
                                onClick={() => gitAction.mutate({ scopeId, repositoryId: repository.repositoryId, action: 'pull' })}
                              >
                                <Icon name="ArrowDown" size="sm" /> Pull
                              </button>
                              <button
                                type="button"
                                disabled={repository.dirtyCount > 0 || !repository.mutable || gitAction.isPending}
                                onClick={() => gitAction.mutate({ scopeId, repositoryId: repository.repositoryId, action: 'push' })}
                              >
                                <Icon name="ArrowUp" size="sm" /> Push
                              </button>
                            </div>
                          </div>
                        )}
                        {repository.currentBranch && repository.currentBranch !== repository.baseBranch && !repository.currentBranch.startsWith('lilka/') && (
                          <p>
                            Branch criada no trabalho: <strong>{repository.currentBranch}</strong>
                          </p>
                        )}
                        {scopeId && repository.blockedReason && (
                          <p className="lk-tig-context-popover__blocked">
                            {repository.blockedReason}
                            {repository.dirtyCount > 0 && (
                              <button type="button" onClick={openChanges}>
                                Abrir alterações
                              </button>
                            )}
                          </p>
                        )}
                        <details>
                          <summary>Detalhes técnicos</summary>
                          <p>
                            {repository.detached || repository.currentBranch?.startsWith('lilka/')
                              ? 'Execução Git isolada e gerenciada pelo Lilka.'
                              : `Branch Git ativa: ${repository.currentBranch}`}
                          </p>
                        </details>
                      </div>
                    ))}
                  {mutationError && (
                    <p className="lk-tig-context-popover__error" role="alert">
                      {mutationError}
                    </p>
                  )}
                </div>
              )}
            </section>
          </>,
          document.body,
        )}
    </div>
  );
}
