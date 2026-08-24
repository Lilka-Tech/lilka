import type { CSSProperties, MouseEvent, RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { dispatchOpenCoworkScratch, setPendingCoworkScratch } from '@/client/lilka/features/code/utils/coworkScratchBridge';
import { readProjectActiveGitRepo, writeProjectActiveGitRepo } from '@/client/lilka/features/projects/components/GitBranchBar/projectGitBarStorage';
import { resolveActiveGitRepository } from '@/client/lilka/features/projects/components/GitBranchBar/resolveActiveGitRepository';
import { trpc } from '@/client/lilka/service';

interface GitBranchBarProps {
  projectId: string;
}

const menuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 200,
  maxWidth: 320,
  maxHeight: 'min(360px, calc(100vh - 80px))',
  overflowY: 'auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 8,
  boxShadow: '0 -6px 24px rgba(0,0,0,0.3)',
  padding: '4px 0',
  zIndex: 1000,
};

const itemStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '6px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 11.5,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'inherit',
};

const popoverStyle: CSSProperties = {
  position: 'fixed',
  width: 280,
  padding: 10,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 8,
  boxShadow: '0 -6px 24px rgba(0,0,0,0.3)',
  zIndex: 1000,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '6px 8px',
  fontSize: 12,
  fontFamily: 'inherit',
};

function branchLabel(branch: string, detached: boolean): string {
  if (detached) return `HEAD (${branch.slice(0, 7)})`;
  return branch;
}

function gitSyncStatus(ahead: number | null, behind: number | null, hasUpstream: boolean): { ahead: number; behind: number } | null {
  if (!hasUpstream) return null;
  const aheadCount = ahead && ahead > 0 ? ahead : 0;
  const behindCount = behind && behind > 0 ? behind : 0;
  if (aheadCount === 0 && behindCount === 0) return null;
  return { ahead: aheadCount, behind: behindCount };
}

function gitSyncTooltip(sync: { ahead: number; behind: number } | null): string | undefined {
  if (!sync) return undefined;
  const parts: string[] = [];
  if (sync.ahead > 0) parts.push(`${sync.ahead} commit(s) à frente do upstream`);
  if (sync.behind > 0) parts.push(`${sync.behind} commit(s) atrás do upstream`);
  return parts.join(' · ');
}

function GitIconButton({
  label,
  icon,
  disabled,
  onClick,
  onContextMenu,
  buttonRef,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Tooltip label={label}>
      <button
        ref={buttonRef}
        type="button"
        className="lk-electron-bottombar__git-action lk-electron-bottombar__git-action--icon lk-electron-bottombar__delayed-tip"
        disabled={disabled}
        onClick={onClick}
        onContextMenu={onContextMenu}
        aria-label={label}
      >
        <Icon name={icon} size="sm" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

function GitPushOptionsModal({
  open,
  busy,
  onClose,
  onForceWithLease,
  onForcePush,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onForceWithLease: () => void;
  onForcePush: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  if (!open) return null;

  return createPortal(
    <div className="lk-git-push-options-overlay" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <section className="lk-git-push-options-dialog" role="dialog" aria-modal="true" aria-labelledby="lk-git-push-options-title">
        <header className="lk-git-push-options-dialog__header">
          <h2 id="lk-git-push-options-title" className="lk-git-push-options-dialog__title">
            Push forçado
          </h2>
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar" onClick={onClose} disabled={busy}>
            <Icon name="X" size="sm" />
          </Button>
        </header>
        <p className="lk-git-push-options-dialog__description">
          Use quando o histórico remoto divergiu. Force push with lease é mais seguro; force push sobrescreve sem verificação extra.
        </p>
        <div className="lk-git-push-options-dialog__actions">
          <Button variant="accent" size="sm" disabled={busy} onClick={onForceWithLease}>
            Force push with lease
          </Button>
          <Button variant="default" size="sm" disabled={busy} onClick={onForcePush} style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}>
            Force push
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function GitBranchBar({ projectId }: GitBranchBarProps) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: projectId }, { staleTime: 30_000 });
  const project = projectQuery.data;
  const gitEnabled = Boolean(
    project?.localFolderPath && project.workspaceKind !== 'home' && project.workspaceKind !== 'unconfigured' && (project.gitRepositories?.length ?? 0) > 0,
  );

  const [activeRepositoryPath, setActiveRepositoryPath] = useState<string | null>(null);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [pushErrorDialog, setPushErrorDialog] = useState<{ message: string; output: string } | null>(null);
  const [pushOptionsOpen, setPushOptionsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const commitButtonRef = useRef<HTMLButtonElement>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);

  const overviewQuery = trpc.gitStatusRouter.queryProjectGitOverview.useQuery(
    { projectId },
    { enabled: gitEnabled, refetchInterval: 30_000, staleTime: 5_000 },
  );

  useEffect(() => {
    if (!project?.gitRepositories?.length || !overviewQuery.data?.repositories.length) return;
    const stored = readProjectActiveGitRepo(projectId);
    const resolved = resolveActiveGitRepository(stored, project.gitRepositories, overviewQuery.data.repositories);
    setActiveRepositoryPath(resolved.path);
    if (resolved.path !== stored) writeProjectActiveGitRepo(projectId, resolved.path);
  }, [overviewQuery.data?.repositories, project?.gitRepositories, projectId]);

  useEffect(() => {
    if (!branchMenuOpen && !commitOpen && !createOpen) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (commitButtonRef.current?.contains(target)) return;
      if (createButtonRef.current?.contains(target)) return;
      setBranchMenuOpen(false);
      setCommitOpen(false);
      setCreateOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBranchMenuOpen(false);
        setCommitOpen(false);
        setCreateOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [branchMenuOpen, commitOpen, createOpen]);

  const activeOverview = useMemo(() => {
    if (!overviewQuery.data?.repositories.length) return null;
    if (!activeRepositoryPath) return overviewQuery.data.repositories[0] ?? null;
    return overviewQuery.data.repositories.find((repo) => repo.path === activeRepositoryPath) ?? overviewQuery.data.repositories[0] ?? null;
  }, [activeRepositoryPath, overviewQuery.data?.repositories]);

  const branchesQuery = trpc.gitStatusRouter.queryRepositoryBranches.useQuery(
    { projectId, repositoryPath: activeOverview?.path ?? '' },
    { enabled: gitEnabled && Boolean(activeOverview?.path) && branchMenuOpen, staleTime: 5_000 },
  );

  const invalidateGit = useCallback(async () => {
    await Promise.all([
      utils.gitStatusRouter.queryProjectGitOverview.invalidate({ projectId }),
      activeOverview?.path
        ? utils.gitStatusRouter.queryRepositoryBranches.invalidate({ projectId, repositoryPath: activeOverview.path })
        : Promise.resolve(),
      utils.gitStatusRouter.queryWorkspaceGitStatus.invalidate(),
      utils.gitStatusRouter.queryGitStatus.invalidate(),
    ]);
  }, [activeOverview?.path, projectId, utils]);

  const checkoutMutation = trpc.gitStatusRouter.checkoutRepositoryBranch.useMutation({
    onSuccess: async () => {
      setBranchMenuOpen(false);
      setActionError(null);
      await invalidateGit();
    },
    onError: (error) => setActionError(error.message),
  });

  const createMutation = trpc.gitStatusRouter.createRepositoryBranch.useMutation({
    onSuccess: async () => {
      setCreateOpen(false);
      setNewBranchName('');
      setActionError(null);
      await invalidateGit();
    },
    onError: (error) => setActionError(error.message),
  });

  const pullMutation = trpc.gitStatusRouter.pullRepository.useMutation({
    onSuccess: async () => {
      setActionError(null);
      await invalidateGit();
    },
    onError: (error) => setActionError(error.message),
  });

  const pushMutation = trpc.gitStatusRouter.pushRepository.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setPushOptionsOpen(false);
      await invalidateGit();
    },
    onError: (error) => {
      setActionError(error.message);
      setPushErrorDialog({ message: error.message, output: error.message });
    },
  });

  const commitMutation = trpc.gitStatusRouter.commitRepository.useMutation({
    onSuccess: async () => {
      setCommitOpen(false);
      setCommitMessage('');
      setActionError(null);
      await invalidateGit();
    },
    onError: (error) => setActionError(error.message),
  });

  const multiRepo = (project?.gitRepositories?.length ?? 0) > 1;
  const busy =
    checkoutMutation.isPending ||
    createMutation.isPending ||
    pullMutation.isPending ||
    pushMutation.isPending ||
    commitMutation.isPending;

  const openBranchMenu = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setMenuPos({ top: rect.top - 8, left: Math.max(8, rect.right - 240) });
    setBranchMenuOpen(true);
    setCommitOpen(false);
    setCreateOpen(false);
  }, []);

  const openPopoverAbove = useCallback((anchor: HTMLButtonElement | null, setter: (value: boolean) => void) => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    setPopoverPos({ top: rect.top - 8, left: Math.max(8, rect.right - 280) });
    setter(true);
    setBranchMenuOpen(false);
  }, []);

  const openPushOutputInCowork = useCallback(() => {
    if (!pushErrorDialog) return;
    const detail = {
      projectId,
      title: 'Saída do git push',
      content: pushErrorDialog.output,
      language: 'plaintext',
    };
    setPendingCoworkScratch(detail);
    navigate(`/projects/${projectId}/code`);
    dispatchOpenCoworkScratch(detail);
    setPushErrorDialog(null);
  }, [navigate, projectId, pushErrorDialog]);

  const runPush = useCallback(
    (options?: { force?: boolean; forceWithLease?: boolean }) => {
      if (!activeOverview) return;
      setPushOptionsOpen(false);
      pushMutation.mutate({
        projectId,
        repositoryPath: activeOverview.path,
        setUpstream: !activeOverview.hasUpstream,
        force: options?.force,
        forceWithLease: options?.forceWithLease,
      });
    },
    [activeOverview, projectId, pushMutation],
  );

  const openPushOptions = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (busy || activeOverview?.detached || !activeOverview?.hasOrigin) return;
      setPushOptionsOpen(true);
    },
    [activeOverview?.detached, activeOverview?.hasOrigin, busy],
  );

  if (!gitEnabled || !activeOverview) return null;

  const displayLabel = branchLabel(activeOverview.branch, activeOverview.detached);
  const syncStatus = gitSyncStatus(activeOverview.ahead, activeOverview.behind, activeOverview.hasUpstream);
  const syncTooltip = gitSyncTooltip(syncStatus);
  const branchTitle = [displayLabel, syncTooltip, actionError].filter(Boolean).join('\n\n');
  const shellTitle = actionError ? `${displayLabel}\n\n${actionError}` : branchTitle;

  return (
    <div className="lk-electron-bottombar__git-bar" aria-label="Controles Git">
      <div
        className={`lk-electron-bottombar__git-shell${actionError ? ' lk-electron-bottombar__git-shell--error' : ''}`}
        title={shellTitle}
      >
        {multiRepo ? (
          <>
            <select
              className="lk-electron-bottombar__git-repo-select"
              value={activeOverview.path}
              onChange={(event) => {
                const next = event.target.value;
                setActiveRepositoryPath(next);
                writeProjectActiveGitRepo(projectId, next);
              }}
              aria-label="Repositório"
            >
              {overviewQuery.data?.repositories.map((repo) => (
                <option key={repo.path} value={repo.path}>
                  {repo.name}
                </option>
              ))}
            </select>
            <span className="lk-electron-bottombar__git-sep" aria-hidden="true" />
          </>
        ) : null}

        <Tooltip label="Branch">
          <button
            ref={triggerRef}
            type="button"
            className="lk-electron-bottombar__git-branch-trigger lk-electron-bottombar__delayed-tip"
            onClick={() => (branchMenuOpen ? setBranchMenuOpen(false) : openBranchMenu())}
            disabled={busy}
            aria-expanded={branchMenuOpen}
            title={branchTitle}
          >
            <Icon name="GitBranch" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: 'var(--lk-fg-4)' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayLabel}</span>
            {syncStatus ? (
              <span className="lk-electron-bottombar__git-sync" aria-label={syncTooltip ?? 'Status de sync'} title={syncTooltip}>
                {syncStatus.ahead > 0 ? <span className="lk-electron-bottombar__git-sync-ahead">↑{syncStatus.ahead}</span> : null}
                {syncStatus.behind > 0 ? <span className="lk-electron-bottombar__git-sync-behind">↓{syncStatus.behind}</span> : null}
              </span>
            ) : null}
            <span className="lk-electron-bottombar__git-branch-chevron" aria-hidden="true">
              ▾
            </span>
          </button>
        </Tooltip>

        <span className="lk-electron-bottombar__git-sep" aria-hidden="true" />

        <GitIconButton
          label="Pull"
          icon="ArrowDown"
          disabled={busy || !activeOverview.hasUpstream}
          onClick={() => pullMutation.mutate({ projectId, repositoryPath: activeOverview.path })}
        />
        <GitIconButton
          label="Push"
          icon="ArrowUp"
          disabled={busy || activeOverview.detached || !activeOverview.hasOrigin}
          onClick={() => runPush()}
          onContextMenu={openPushOptions}
        />
        <GitIconButton
          label="Commit"
          icon="GitCommit"
          disabled={busy}
          buttonRef={commitButtonRef}
          onClick={() => openPopoverAbove(commitButtonRef.current, setCommitOpen)}
        />
        <GitIconButton
          label="Nova branch"
          icon="Plus"
          disabled={busy}
          buttonRef={createButtonRef}
          onClick={() => openPopoverAbove(createButtonRef.current, setCreateOpen)}
        />
      </div>

      <GitPushOptionsModal
        open={pushOptionsOpen}
        busy={pushMutation.isPending}
        onClose={() => setPushOptionsOpen(false)}
        onForceWithLease={() => runPush({ forceWithLease: true })}
        onForcePush={() => runPush({ force: true })}
      />

      <ConfirmDialog
        isOpen={Boolean(pushErrorDialog)}
        title="Falha no push"
        message="Ver saída do git no Cowork?"
        confirmLabel="Ver saída"
        cancelLabel="Fechar"
        variant="primary"
        onConfirm={openPushOutputInCowork}
        onCancel={() => setPushErrorDialog(null)}
      />

      {branchMenuOpen && menuPos
        ? createPortal(
            <div
              ref={(node) => {
                if (!node || !menuPos) return;
                node.style.top = `${Math.max(8, menuPos.top - node.offsetHeight)}px`;
                node.style.left = `${menuPos.left}px`;
              }}
              style={{ ...menuStyle, top: menuPos.top, left: menuPos.left }}
              role="menu"
            >
              {(branchesQuery.data?.branches ?? []).map((branch) => (
                <button
                  key={branch}
                  type="button"
                  style={{
                    ...itemStyle,
                    color: branch === activeOverview.branch ? 'var(--lk-accent)' : 'var(--lk-fg)',
                    fontWeight: branch === activeOverview.branch ? 650 : 500,
                  }}
                  onClick={() =>
                    checkoutMutation.mutate({
                      projectId,
                      repositoryPath: activeOverview.path,
                      branch,
                    })
                  }
                >
                  {branch}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}

      {commitOpen && popoverPos
        ? createPortal(
            <div
              ref={(node) => {
                if (!node || !popoverPos) return;
                node.style.top = `${Math.max(8, popoverPos.top - node.offsetHeight)}px`;
                node.style.left = `${popoverPos.left}px`;
              }}
              style={{ ...popoverStyle, top: popoverPos.top, left: popoverPos.left }}
            >
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                {activeOverview.stagedCount > 0
                  ? `${activeOverview.stagedCount} arquivo(s) staged`
                  : 'Nada staged — use o painel Cowork para stage.'}
              </div>
              <input
                style={inputStyle}
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                placeholder="Mensagem"
                autoFocus
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <Button variant="ghost" size="sm" onClick={() => setCommitOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!commitMessage.trim() || activeOverview.stagedCount <= 0 || commitMutation.isPending}
                  onClick={() =>
                    commitMutation.mutate({
                      projectId,
                      repositoryPath: activeOverview.path,
                      message: commitMessage.trim(),
                    })
                  }
                >
                  Commit
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}

      {createOpen && popoverPos
        ? createPortal(
            <div
              ref={(node) => {
                if (!node || !popoverPos) return;
                node.style.top = `${Math.max(8, popoverPos.top - node.offsetHeight)}px`;
                node.style.left = `${popoverPos.left}px`;
              }}
              style={{ ...popoverStyle, top: popoverPos.top, left: popoverPos.left }}
            >
              <input
                style={inputStyle}
                value={newBranchName}
                onChange={(event) => setNewBranchName(event.target.value)}
                placeholder="Nome da branch"
                autoFocus
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!newBranchName.trim() || createMutation.isPending}
                  onClick={() =>
                    createMutation.mutate({
                      projectId,
                      repositoryPath: activeOverview.path,
                      name: newBranchName.trim(),
                    })
                  }
                >
                  Criar
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
