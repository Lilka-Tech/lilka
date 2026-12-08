import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { WorkspaceSelection, WorkspaceSelectionMember, WorktreeDescriptor } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { repositoryFolderLabel, resolveWorkspaceRepository, workspaceRepositoryFolderLabel } from '../projectGitWorkspace';
import { selectProjectWorkspace, toWorkspaceSelectionInput } from '../views/workspace-selection-input';

interface ProjectWorktreeSwitcherProps {
  projectId: string;
  projectName?: string | null;
}

const wrapperStyle: CSSProperties = {
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  maxWidth: '100%',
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
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  maxWidth: 'min(240px, 28vw)',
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
  color: 'var(--lk-fg-2)',
};

const menuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 220,
  maxWidth: 340,
  maxHeight: 'min(520px, calc(100vh - 60px))',
  overflowY: 'auto',
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  padding: '4px 0',
  zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  paddingTop: 8,
  paddingRight: 12,
  paddingBottom: 8,
  paddingLeft: 12,
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 12,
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
  fontWeight: 600,
};

const sectionLabelStyle: CSSProperties = {
  padding: '8px 12px 4px',
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: 0.4,
  textTransform: 'uppercase',
  color: 'var(--lk-fg-4)',
};

const nameSpanStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

function buildMainSelection(
  repositories: ReadonlyArray<{ repositoryPath: string; worktrees: ReadonlyArray<WorktreeDescriptor> }>,
): WorkspaceSelection | undefined {
  const mainMembers = repositories.flatMap((repository) => {
    const main = repository.worktrees.find((member) => member.isMain) ?? repository.worktrees[0];
    return main ? [toWorkspaceSelectionInput(main)] : [];
  });
  return mainMembers.length && mainMembers.length === repositories.length ? { version: 1, members: mainMembers } : undefined;
}

function memberBranchLabel(member: WorkspaceSelectionMember): string {
  return member.branch || member.worktreePath.split('/').at(-1) || member.worktreePath;
}

function workspaceLabel(
  repositories: ReadonlyArray<{ repositoryPath: string; repositoryRelativePath: string; worktrees: ReadonlyArray<WorktreeDescriptor> }>,
  selection: WorkspaceSelection | undefined,
  mainSelection: WorkspaceSelection | undefined,
): string {
  const active = selection ?? mainSelection;
  if (!active || !repositories.length) return uiText('work.mainWorkspace');

  const allOnMain = Boolean(mainSelection && active.members.every((member) => mainSelection.members.some((main) => main.worktreePath === member.worktreePath)));
  if (allOnMain) return uiText('work.mainWorkspace');

  if (repositories.length === 1) {
    const repository = repositories[0]!;
    const member = active.members.find((item) => item.repositoryPath === repository.repositoryPath);
    if (!member) return uiText('work.mainWorkspace');
    const onMain = repository.worktrees.some((worktree) => worktree.worktreePath === member.worktreePath && worktree.isMain);
    return onMain ? uiText('work.mainWorkspace') : memberBranchLabel(member);
  }

  return repositories
    .map((repository) => {
      const member = active.members.find((item) => item.repositoryPath === repository.repositoryPath);
      if (!member) return null;
      const folder = repositoryFolderLabel(repository.repositoryRelativePath);
      const branch = memberBranchLabel(member);
      return `${folder} · ${branch}`;
    })
    .filter(Boolean)
    .join(' · ');
}

export function ProjectWorktreeSwitcher({ projectId, projectName }: ProjectWorktreeSwitcherProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const utils = trpc.useUtils();
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { staleTime: 5_000 });
  const setWorkspace = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: async (_selection, input) => {
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId: input.projectId });
      await utils.projectRouter.queryProjectById.invalidate({ id: String(input.projectId) });
      await utils.worktreeRouter.queryWorkspaceChanges.invalidate();
    },
  });

  useEffect(() => {
    if (open) void worktrees.refetch();
  }, [open, worktrees.refetch]);

  const repositories = worktrees.data?.repositories ?? [];
  const repositoryInputs = useMemo(
    () => repositories.map((repository) => ({ repositoryPath: repository.repositoryPath, worktrees: repository.worktrees })),
    [repositories],
  );
  const mainSelection = useMemo(() => buildMainSelection(repositoryInputs), [repositoryInputs]);
  const selection = worktrees.data?.selection ?? mainSelection;
  const activeRepository = resolveWorkspaceRepository(repositories, searchParams.get('repository'));
  const currentLabel = activeRepository ? workspaceLabel([activeRepository], selection, undefined) : uiText('work.mainWorkspace');
  const folderLabel = workspaceRepositoryFolderLabel(activeRepository ? [activeRepository] : []);
  const menuAriaLabel = projectName ? uiText('work.projectWorktrees', { name: projectName }) : uiText('work.mainWorkspace');
  const multiRepository = repositories.length > 1;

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
    focusFirstMenuItem(menuRef.current);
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

  const handleSelect = async (next: WorkspaceSelection | null) => {
    if (!next) return;
    try {
      await setWorkspace.mutateAsync({ projectId, selection: next });
      setOpen(false);
    } catch {
      // mutation error surfaced below
    }
  };

  if (worktrees.isLoading || worktrees.error || !repositories.length) return null;

  const renderRepositoryGroup = (repository: (typeof repositories)[number]) => {
    const folder = repositoryFolderLabel(repository.repositoryRelativePath);
    const mainMember = repository.worktrees.find((member) => member.isMain) ?? repository.worktrees[0];
    const activeMember = selection?.members.find((member) => member.repositoryPath === repository.repositoryPath);
    const mainActiveForRepo = Boolean(mainMember && activeMember?.worktreePath === mainMember.worktreePath);
    const mainNext = mainMember && selection ? selectProjectWorkspace(selection, repositoryInputs, mainMember) : null;

    return (
      <div key={repository.repositoryPath} role="group" aria-label={folder}>
        {multiRepository ? <div style={sectionLabelStyle}>{folder}</div> : null}
        {mainMember ? (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={mainActiveForRepo}
            disabled={setWorkspace.isPending || !mainNext}
            style={mainActiveForRepo ? activeItemStyle : { ...itemStyle, paddingLeft: multiRepository ? 20 : 12 }}
            onClick={() => void handleSelect(mainNext)}
          >
            <Icon name={mainActiveForRepo ? 'Check' : 'Folder'} size="sm" />
            <span style={nameSpanStyle}>{memberBranchLabel(mainMember)}</span>
          </button>
        ) : null}
        {repository.worktrees
          .filter((member) => !member.isMain)
          .map((member) => {
            const active = activeMember?.worktreePath === member.worktreePath;
            const next = selection ? selectProjectWorkspace(selection, repositoryInputs, member) : null;
            return (
              <button
                key={member.worktreePath}
                type="button"
                role="menuitemradio"
                aria-checked={Boolean(active)}
                disabled={setWorkspace.isPending || !next}
                title={member.worktreePath}
                style={{ ...(active ? activeItemStyle : itemStyle), paddingLeft: multiRepository ? 28 : 20 }}
                onClick={() => void handleSelect(next)}
              >
                <Icon name={active ? 'Check' : 'Branch'} size="sm" />
                <span style={nameSpanStyle}>{memberBranchLabel(member)}</span>
              </button>
            );
          })}
      </div>
    );
  };

  return (
    <div ref={wrapperRef} style={wrapperStyle}>
      {folderLabel ? (
        <>
          <span aria-hidden="true">›</span>
          {multiRepository ? (
            <select
              aria-label={uiText('projects.select.repository.ab595a')}
              value={activeRepository?.repositoryPath ?? ''}
              style={{ ...triggerStyle, fieldSizing: 'content', minWidth: 0, maxWidth: 'min(240px, 24vw)', flex: '0 1 auto' }}
              onChange={(event) => {
                const repositoryPath = event.target.value;
                setSearchParams(
                  (current) => {
                    const next = new URLSearchParams(current);
                    next.set('repository', repositoryPath);
                    return next;
                  },
                  { replace: true },
                );
              }}
            >
              {repositories.map((repository) => (
                <option key={repository.repositoryPath} value={repository.repositoryPath}>
                  {repositoryFolderLabel(repository.repositoryRelativePath)}
                </option>
              ))}
            </select>
          ) : (
            <span style={{ ...nameSpanStyle, flex: '0 1 auto', maxWidth: 'min(240px, 24vw)' }} title={folderLabel}>
              {folderLabel}
            </span>
          )}
        </>
      ) : null}
      {folderLabel ? <span aria-hidden="true">›</span> : null}
      <button
        ref={triggerRef}
        type="button"
        style={hovered ? triggerHoverStyle : triggerStyle}
        onClick={openMenu}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={menuAriaLabel}
      >
        <Icon name="Branch" size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.85 }} />
        <span style={nameSpanStyle}>{currentLabel}</span>
        <Icon name="Chev" size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ ...menuStyle, top: menuPos.top, left: menuPos.left }}
              aria-label={menuAriaLabel}
              onKeyDown={(event) => rovingFocusOnKeyDown(event)}
            >
              {setWorkspace.error ? (
                <Text as="p" role="alert" size={12} tone="err" style={{ padding: '4px 12px' }}>
                  {setWorkspace.error.message}
                </Text>
              ) : null}
              {activeRepository ? renderRepositoryGroup(activeRepository) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
