import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { projectWorkspacePath, writeLastActiveProjectId } from '../projectWorkspaceStorage';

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
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const utils = trpc.useUtils();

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

  const handleSelect = (projectId: string) => {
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
        <span style={nameSpanStyle}>{currentProjectName ?? uiText('components.projects.2ae76d')}</span>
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
              {projects.map((project) => {
                const isCurrent = project.id === currentProjectId;
                const isRowHovered = hoveredItemId === project.id;
                return (
                  <div key={project.id} style={{ ...rowStyle, background: isRowHovered ? 'var(--lk-accent-soft)' : 'transparent' }}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrent}
                      style={{ ...(isCurrent ? activeItemStyle : itemStyle), ...rowItemStyle, background: 'transparent' }}
                      onClick={() => handleSelect(project.id)}
                      onMouseEnter={() => {
                        prefetchProject(project.id);
                        setHoveredItemId(project.id);
                      }}
                      onMouseLeave={() => setHoveredItemId((current) => (current === project.id ? null : current))}
                    >
                      {isCurrent ? (
                        <Icon name="Check" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />
                      ) : (
                        <span style={{ width: 12, flexShrink: 0 }} />
                      )}
                      <span style={nameSpanStyle}>{project.name}</span>
                    </button>
                    <button
                      type="button"
                      style={{
                        ...gearButtonStyle,
                        opacity: isRowHovered ? 1 : 0,
                        pointerEvents: isRowHovered ? 'auto' : 'none',
                        background: isRowHovered ? 'var(--lk-accent-soft)' : 'transparent',
                        color: isRowHovered ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                      }}
                      aria-label={uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')}
                      title={uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')}
                      aria-hidden={!isRowHovered}
                      tabIndex={isRowHovered ? 0 : -1}
                      onMouseEnter={() => setHoveredItemId(project.id)}
                      onMouseLeave={() => setHoveredItemId((current) => (current === project.id ? null : current))}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleOpenHarness(project.id);
                      }}
                    >
                      <Icon name="Settings" size="sm" style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  ) : null;
}
