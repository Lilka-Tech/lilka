import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath, writeLastActiveProjectId } from '@/client/lilka/lib/projectWorkspaceStorage';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';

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
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const harnessSuffix = harnessSectionSuffixFromPath(location.pathname);
  const isInHarness = harnessSuffix !== null;

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const utils = trpc.useUtils();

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

  const projects = (projectsQuery.data ?? []).slice().sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const handleSelect = (projectId: string) => {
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
    if (open) focusFirstMenuItem(menuRef.current);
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
        <Icon name="Chev" size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ ...menuStyle, top: menuPos.top, left: menuPos.left }}
              aria-label={uiText('components.select.project.3d8174')}
              onKeyDown={(event) => rovingFocusOnKeyDown(event)}
            >
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={project.id === currentProjectId}
                  style={{ ...itemStyle, ...(project.id === currentProjectId ? { color: 'var(--lk-accent)' } : {}) }}
                  onClick={() => handleSelect(project.id)}
                  onMouseEnter={() => prefetchProject(project.id)}
                >
                  <Icon name={project.id === currentProjectId ? 'Check' : 'Folder'} size="sm" />
                  <span style={nameSpanStyle}>{project.name}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  ) : null;
}
