import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useProjectActivity } from '@/client/lilka/features/inbox/useProjectActivity';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { useOrderedProjects } from '@/client/lilka/lib/projectOrderStorage';
import { projectWorkspacePath, writeLastActiveProjectId } from '@/client/lilka/lib/projectWorkspaceStorage';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import styles from './ProjectSwitcherDropdown.module.css';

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
  height: 24,
  padding: '0 8px',
  borderRadius: 5,
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  maxWidth: 'min(260px, 30vw)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  boxShadow: 'none',
  transition: 'background 120ms ease, color 120ms ease',
  appearance: 'none',
  WebkitAppearance: 'none',
} as CSSProperties;

const triggerHoverStyle: CSSProperties = {
  ...triggerStyle,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
};

const menuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 240,
  maxWidth: 340,
  maxHeight: 'min(520px, calc(100vh - 60px))',
  overflowY: 'auto',
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  padding: '4px 0',
  // Matches --lk-z-dropdown in globals.css; above the fixed titlebar (--lk-z-chrome).
  zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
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
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  transition: 'background 80ms ease',
};

const nameSpanStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

function harnessSectionSuffixFromPath(pathname: string): string | null {
  const match = /^\/projects\/[^/]+\/harness(?:\/(.*))?$/.exec(pathname);
  if (!match) return null;
  const segments = (match[1] ?? '').split('/').filter(Boolean);
  if (segments.length >= 2) return `${segments[0]}/${segments[1]}`;
  if (segments.length === 1) return segments[0];
  return '';
}

export function ProjectSwitcherDropdown({ currentProjectId, currentProjectName }: ProjectSwitcherDropdownProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const suppressNextClickRef = useRef(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const harnessSuffix = harnessSectionSuffixFromPath(location.pathname);
  const isInHarness = harnessSuffix !== null;

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const { byProjectId } = useProjectActivity(Boolean(currentProjectId));
  const utils = trpc.useUtils();

  const otherProjectActivity = useMemo(() => {
    let running = false;
    let unread = false;
    for (const [projectId, entry] of byProjectId) {
      if (projectId === currentProjectId) continue;
      if (entry.runningCount > 0) running = true;
      if (entry.unreadCount > 0) unread = true;
    }
    return { running, unread, any: running || unread };
  }, [byProjectId, currentProjectId]);

  // Same warm-up as the projects list: prefetch the target project's data so the
  // switch does not wait for the request to start only after the shell mounts.
  const prefetchProject = useCallback(
    (projectId: string) => {
      if (projectId === currentProjectId) return;
      prefetchRouteChunk(isInHarness ? 'harness' : 'projectWork');
      void utils.projectRouter.queryProjectById.prefetch({ id: projectId });
      void utils.projectRouter.getProjectSyncState.prefetch({ projectId });
    },
    [currentProjectId, isInHarness, utils],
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

  const { orderedProjects: projects, reorderProjects, moveProjectByOffset } = useOrderedProjects(projectsQuery.data ?? []);

  const handleSelect = (projectId: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    writeLastActiveProjectId(projectId);
    if (isInHarness) {
      const target = harnessSuffix ? `/projects/${projectId}/harness/${harnessSuffix}` : projectWorkspacePath(projectId, 'harness');
      navigate(target);
      setOpen(false);
      return;
    }
    navigate(projectWorkspacePath(projectId, 'work'), { state: { newProjectConversation: crypto.randomUUID() } });
    setOpen(false);
  };

  useEffect(() => {
    if (!open) {
      setDraggingId(null);
      setDropTarget(null);
      return;
    }
    focusFirstMenuItem(menuRef.current);
  }, [open]);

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
        <span style={nameSpanStyle}>{currentProjectName || uiText('components.projects.2ae76d')}</span>
        {otherProjectActivity.any ? (
          <span
            className={otherProjectActivity.running ? `${styles.triggerIndicator} ${styles.triggerIndicatorRunning}` : styles.triggerIndicator}
            data-testid="project-switcher-other-activity-dot"
            data-running={otherProjectActivity.running ? 'true' : 'false'}
            data-unread={otherProjectActivity.unread ? 'true' : 'false'}
            title={uiText('projects.switcher.otherActivity')}
            aria-hidden="true"
          />
        ) : null}
        <Icon name="Chev" size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ ...menuStyle, top: menuPos.top, left: menuPos.left }}
              aria-label={uiText('components.select.project.3d8174')}
              onKeyDown={(event) => {
                if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                  const focused = document.activeElement as HTMLElement | null;
                  const projectId = focused?.dataset.projectId;
                  if (projectId) {
                    event.preventDefault();
                    moveProjectByOffset(projectId, event.key === 'ArrowUp' ? -1 : 1);
                    requestAnimationFrame(() => {
                      menuRef.current?.querySelector<HTMLButtonElement>(`[data-project-id="${projectId}"]`)?.focus();
                    });
                    return;
                  }
                }
                rovingFocusOnKeyDown(event);
              }}
            >
              {projects.map((project) => {
                const activity = byProjectId.get(project.id);
                const isRunning = (activity?.runningCount ?? 0) > 0;
                const unreadCount = activity?.unreadCount ?? 0;
                const isDragging = draggingId === project.id;
                const isDropBefore = dropTarget?.id === project.id && dropTarget.position === 'before';
                const isDropAfter = dropTarget?.id === project.id && dropTarget.position === 'after';
                const rowClassName = [
                  styles.menuItem,
                  isDragging ? styles.menuItemDragging : '',
                  isDropBefore ? styles.menuItemDropBefore : '',
                  isDropAfter ? styles.menuItemDropAfter : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={project.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={project.id === currentProjectId}
                    data-testid={`project-switcher-item-${project.id}`}
                    data-project-id={project.id}
                    draggable={projects.length > 1}
                    className={rowClassName}
                    style={{ ...itemStyle, ...(project.id === currentProjectId ? { color: 'var(--lk-accent)' } : {}) }}
                    onClick={() => handleSelect(project.id)}
                    onMouseEnter={() => prefetchProject(project.id)}
                    onDragStart={(event) => {
                      setDraggingId(project.id);
                      suppressNextClickRef.current = true;
                      event.dataTransfer?.setData('text/plain', project.id);
                      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(event) => {
                      if (!draggingId || draggingId === project.id) return;
                      event.preventDefault();
                      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                      const rect = event.currentTarget.getBoundingClientRect();
                      const position: 'before' | 'after' = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                      setDropTarget((current) => (current?.id === project.id && current.position === position ? current : { id: project.id, position }));
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const sourceId = draggingId || event.dataTransfer?.getData('text/plain') || '';
                      if (sourceId && sourceId !== project.id) {
                        const rect = event.currentTarget.getBoundingClientRect();
                        const position: 'before' | 'after' =
                          dropTarget?.id === project.id ? dropTarget.position : event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        reorderProjects(sourceId, project.id, position);
                      }
                      setDraggingId(null);
                      setDropTarget(null);
                      setTimeout(() => {
                        suppressNextClickRef.current = false;
                      }, 0);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDropTarget(null);
                      setTimeout(() => {
                        suppressNextClickRef.current = false;
                      }, 0);
                    }}
                  >
                    {projects.length > 1 ? (
                      <span className={styles.dragHandle} aria-hidden="true">
                        <Icon name="Dots2" size="sm" />
                      </span>
                    ) : null}
                    <Icon name={project.id === currentProjectId ? 'Check' : 'Folder'} size="sm" />
                    <span style={nameSpanStyle}>{project.name}</span>
                    {isRunning || unreadCount > 0 ? (
                      <span className={styles.itemIndicators}>
                        {isRunning ? (
                          <span
                            className={styles.runningSpinner}
                            data-testid={`project-switcher-running-${project.id}`}
                            title={uiText('projects.switcher.running')}
                            aria-hidden="true"
                          />
                        ) : null}
                        {unreadCount > 0 ? (
                          <span
                            className={styles.unreadCount}
                            data-testid={`project-switcher-unread-${project.id}`}
                            title={uiText('projects.switcher.unread', { count: unreadCount })}
                            aria-hidden="true"
                          >
                            {unreadCount > 9 ? '9+' : unreadCount}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  ) : null;
}
