import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import { projectWorkspacePath, writeLastActiveProjectId } from '../projectWorkspaceStorage';
import { toWorkspaceSelectionInput } from '../views/workspace-selection-input';

interface ProjectSwitcherDropdownProps {
  currentProjectId?: string | null;
  currentProjectName?: string | null;
}

const wrapperStyle: CSSProperties = {
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  pointerEvents: 'auto',
  // biome-ignore lint/style/useNamingConvention: vendor-prefixed CSS property required by Electron drag regions
  WebkitAppRegion: 'no-drag',
} as CSSProperties;

const triggerStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  height: 28,
  padding: '0 8px',
  borderRadius: 6,
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12.5,
  fontWeight: 650,
  cursor: 'pointer',
  maxWidth: 'min(260px, 30vw)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  boxShadow: 'none',
  transition: 'background 120ms ease',
  appearance: 'none',
  WebkitAppearance: 'none',
} as CSSProperties;

const triggerHoverStyle: CSSProperties = {
  ...triggerStyle,
  background: 'var(--lk-accent-soft)',
};

const menuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 240,
  maxWidth: 340,
  maxHeight: 'min(520px, calc(100vh - 60px))',
  overflowY: 'auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  padding: '4px 0',
  // Matches --lk-z-dropdown in globals.css; above the fixed titlebar (--lk-z-chrome).
  zIndex: 1000,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '8px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  transition: 'background 80ms ease',
};

const activeItemStyle: CSSProperties = {
  ...itemStyle,
  color: 'var(--lk-accent)',
  fontWeight: 650,
};

const nameSpanStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  width: '100%',
  transition: 'background 80ms ease',
};

const rowItemStyle: CSSProperties = {
  ...itemStyle,
  flex: 1,
  minWidth: 0,
};

const gearButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 28,
  height: 28,
  marginRight: 6,
  flexShrink: 0,
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  transition: 'background 80ms ease, color 80ms ease, opacity 80ms ease',
};

export function ProjectSwitcherDropdown({ currentProjectId, currentProjectName }: ProjectSwitcherDropdownProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const utils = trpc.useUtils();
  const currentWorktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery(
    { projectId: currentProjectId ?? '' },
    { enabled: Boolean(currentProjectId), staleTime: 5_000 },
  );
  const selectedWorktrees =
    currentWorktrees.data?.selection?.members.filter((member) =>
      currentWorktrees.data?.repositories.some((repository) =>
        repository.worktrees.some((worktree) => worktree.worktreePath === member.worktreePath && !worktree.isMain),
      ),
    ) ?? [];
  const currentLabel = [currentProjectName, ...selectedWorktrees.map((member) => member.branch || member.worktreePath.split('/').at(-1))]
    .filter(Boolean)
    .join(' · ');
  const setWorkspace = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: async (_selection, input) => {
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId: input.projectId });
      await utils.projectRouter.queryProjectById.invalidate({ id: String(input.projectId) });
      await utils.worktreeRouter.queryWorkspaceChanges.invalidate();
    },
  });

  // Same warm-up as the projects list: prefetch the target project's data so the
  // switch does not wait for the request to start only after the shell mounts.
  const prefetchProject = useCallback(
    (projectId: string) => {
      if (projectId === currentProjectId) return;
      prefetchRouteChunk('projectWork');
      void utils.projectRouter.queryProjectById.prefetch({ id: projectId });
      void utils.projectRouter.getProjectSyncState.prefetch({ projectId });
    },
    [currentProjectId, utils],
  );

  const openMenu = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setMenuPos({ top: rect.bottom + 6, left: Math.max(8, rect.left) });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const projects = (projectsQuery.data ?? []).slice().sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const handleSelect = async (projectId: string, selection?: WorkspaceSelection) => {
    if (selection) {
      try {
        await setWorkspace.mutateAsync({ projectId, selection });
      } catch {
        return;
      }
    }
    // Always navigate to the project's work (broker) tab, even when it is the
    // current project — the user may be on another tab (e.g. harness) and expect
    // clicking the project name to take them back to the broker view.
    writeLastActiveProjectId(projectId);
    navigate(projectWorkspacePath(projectId, 'work'));
    setOpen(false);
  };

  const handleOpenHarness = (projectId: string) => {
    writeLastActiveProjectId(projectId);
    navigate(projectWorkspacePath(projectId, 'harness'));
    setOpen(false);
  };

  return currentProjectId ? (
    <div ref={wrapperRef} style={wrapperStyle}>
      <button
        ref={triggerRef}
        type="button"
        style={hovered ? triggerHoverStyle : triggerStyle}
        onClick={openMenu}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={currentProjectName ? uiText('projects.current.project.d848fc', { value0: currentProjectName }) : uiText('components.select.project.3d8174')}
      >
        <span style={nameSpanStyle}>{currentLabel || uiText('components.projects.2ae76d')}</span>
        <Icon name={open ? 'Chev' : 'ChevR'} size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ ...menuStyle, top: menuPos.top, left: menuPos.left }}
              aria-label={uiText('components.select.project.3d8174')}
            >
              {setWorkspace.error ? (
                <p role="alert" style={{ padding: '4px 12px', color: 'var(--lk-err)', fontSize: 12 }}>
                  {setWorkspace.error.message}
                </p>
              ) : null}
              {projects.map((project) => (
                <ProjectWorkspaceMenuRows
                  key={project.id}
                  project={project}
                  isCurrent={project.id === currentProjectId}
                  disabled={setWorkspace.isPending}
                  onSelect={handleSelect}
                  onPrefetch={prefetchProject}
                  onOpenHarness={handleOpenHarness}
                />
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  ) : null;
}

function ProjectWorkspaceMenuRows({
  project,
  isCurrent,
  disabled,
  onSelect,
  onPrefetch,
  onOpenHarness,
}: {
  project: { id: string; name: string; localFolderPath?: string | null };
  isCurrent: boolean;
  disabled: boolean;
  onSelect: (projectId: string, selection?: WorkspaceSelection) => Promise<void>;
  onPrefetch: (projectId: string) => void;
  onOpenHarness: (projectId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery(
    { projectId: project.id },
    { enabled: expanded && Boolean(project.localFolderPath), staleTime: 5_000 },
  );
  const repositories = worktrees.data?.repositories ?? [];
  const mainMembers = repositories.flatMap((repository) => {
    const main = repository.worktrees.find((member) => member.isMain) ?? repository.worktrees[0];
    return main ? [toWorkspaceSelectionInput(main)] : [];
  });
  const mainSelection: WorkspaceSelection | undefined =
    mainMembers.length && mainMembers.length === repositories.length ? { version: 1, members: mainMembers } : undefined;
  const selection = worktrees.data?.selection ?? mainSelection;
  const mainActive = isCurrent && !selection?.members.some((member) => !mainMembers.some((main) => main.worktreePath === member.worktreePath));
  return (
    <>
      <div style={rowStyle}>
        <button
          type="button"
          role="menuitemradio"
          aria-checked={isCurrent}
          disabled={disabled}
          style={{ ...rowItemStyle, ...(isCurrent ? { color: 'var(--lk-accent)' } : {}) }}
          onClick={() => void onSelect(project.id)}
          onMouseEnter={() => onPrefetch(project.id)}
        >
          <Icon name={isCurrent ? 'Check' : 'Folder'} size="sm" />
          <span style={nameSpanStyle}>{project.name}</span>
        </button>
        {project.localFolderPath ? (
          <button
            type="button"
            style={gearButtonStyle}
            aria-expanded={expanded}
            aria-controls={`project-worktrees-${project.id}`}
            aria-label={uiText('work.projectWorktrees', { name: project.name })}
            onClick={() => setExpanded((value) => !value)}
          >
            <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" />
          </button>
        ) : null}
        <button
          type="button"
          style={gearButtonStyle}
          aria-label={uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')}
          onClick={() => onOpenHarness(project.id)}
        >
          <Icon name="Settings" size="sm" />
        </button>
      </div>
      {expanded ? (
        <div
          id={`project-worktrees-${project.id}`}
          role="group"
          aria-label={uiText('work.projectWorktrees', { name: project.name })}
          style={{ margin: '0 8px 4px 24px', borderLeft: '1px solid var(--lk-border)' }}
        >
          {worktrees.isLoading ? (
            <p role="status" style={{ padding: 8 }}>
              {uiText('ui.loading.efa64f')}
            </p>
          ) : null}
          {!worktrees.isLoading && !worktrees.error && !repositories.length ? (
            <p role="status" style={{ padding: 8, color: 'var(--lk-fg-3)', fontSize: 12 }}>
              {uiText('work.noProjectWorktrees')}
            </p>
          ) : null}
          {mainSelection ? (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={Boolean(mainActive)}
              disabled={disabled}
              style={mainActive ? activeItemStyle : itemStyle}
              onClick={() => void onSelect(project.id, mainSelection)}
            >
              <Icon name={mainActive ? 'Check' : 'Folder'} size="sm" />
              <span>{uiText('work.mainWorkspace')}</span>
            </button>
          ) : null}
          {worktrees.error ? (
            <p role="alert" style={{ padding: '4px 12px', fontSize: 12, color: 'var(--lk-err)' }}>
              {worktrees.error.message}
            </p>
          ) : null}
          {repositories.flatMap((repository) =>
            repository.worktrees
              .filter((member) => !member.isMain)
              .map((member) => {
                const active = isCurrent && selection?.members.some((selected) => selected.worktreePath === member.worktreePath);
                const next: WorkspaceSelection | undefined = selection
                  ? {
                      version: 1,
                      members: selection.members.map((selected) =>
                        toWorkspaceSelectionInput(selected.repositoryPath === member.repositoryPath ? member : selected),
                      ),
                    }
                  : undefined;
                return (
                  <button
                    key={member.worktreePath}
                    type="button"
                    role="menuitemradio"
                    aria-checked={Boolean(active)}
                    disabled={disabled || !next}
                    title={member.worktreePath}
                    style={{ ...(active ? activeItemStyle : itemStyle), paddingLeft: 30 }}
                    onClick={() => void onSelect(project.id, next)}
                  >
                    <Icon name={active ? 'Check' : 'Branch'} size="sm" />
                    <span style={nameSpanStyle}>
                      {repositories.length > 1 ? `${repository.repositoryRelativePath} · ` : ''}
                      {member.branch || member.worktreePath.split('/').at(-1)}
                    </span>
                  </button>
                );
              }),
          )}
        </div>
      ) : null}
    </>
  );
}
