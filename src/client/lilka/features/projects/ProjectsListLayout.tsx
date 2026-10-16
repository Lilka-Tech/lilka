import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { ConsoleContent } from '@/client/lilka/features/console/ConsolePage';
import { type ConsoleSectionId, isConsoleSectionId } from '@/client/lilka/features/console/console-navigation';
import { MarketView } from '@/client/lilka/features/console/views/MarketView/MarketView';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { InboxPanel } from '@/client/lilka/features/inbox/InboxPanel';
import { SettingsContent } from '@/client/lilka/features/settings/SettingsPage';
import {
  type PersonalSettingsSection,
  type ProjectsHubView,
  parsePersonalSettingsSection,
  parseProjectsHubView,
  projectsHubPath,
} from '@/client/lilka/features/settings/settings-navigation';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { glassSurfaceStyle } from '@/client/lilka/lib/glassSurface';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectWorkspacePath, writeLastActiveProjectId } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

type ProjectsView = ProjectsHubView;

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, 1fr)',
  gap: 10,
  listStyle: 'none',
  margin: 0,
  padding: 0,
};

// Translucent glass so the decorative background (aurora) shows through the card,
// blurred and darkened. Hardcoded rgba (not a theme token) so the frosted look is
// deterministic regardless of the active theme's token resolution.
const CARD_GLASS_BG = 'rgba(22, 22, 27, 0.62)';
const CARD_GLASS_BG_HOVER = 'rgba(34, 34, 40, 0.72)';
const CARD_BORDER = 'rgba(255, 255, 255, 0.08)';
const CARD_BORDER_HOVER = 'rgba(255, 255, 255, 0.16)';

const itemStyle: CSSProperties = {
  background: CARD_GLASS_BG,
  WebkitBackdropFilter: 'blur(18px) saturate(1.2)',
  backdropFilter: 'blur(18px) saturate(1.2)',
  width: '100%',
  minHeight: 136,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 14,
  padding: 14,
  border: `1px solid ${CARD_BORDER}`,
  borderRadius: 10,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  outline: 'none',
  fontFamily: 'var(--lk-ff)',
  textAlign: 'left',
  boxShadow: 'var(--lk-sh-1, 0 1px 2px rgba(0,0,0,0.12))',
  transition: 'border-color 150ms ease-out, background 150ms ease-out, transform 150ms ease-out, box-shadow 150ms ease-out',
};

const itemHoverStyle: CSSProperties = {
  ...itemStyle,
  background: CARD_GLASS_BG_HOVER,
  // A faint light border on hover — never the stark opaque white that was leaking
  // from the theme accent/focus ring.
  borderColor: CARD_BORDER_HOVER,
  transform: 'translateY(-1px)',
  boxShadow: 'var(--lk-sh-2, 0 6px 18px rgba(0,0,0,0.22))',
};

const layoutStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'row',
  width: '100%',
  height: '100%',
  minHeight: 0,
};

const sidebarStyle: CSSProperties = {
  ...glassSurfaceStyle('--lk-bg'),
  width: 216,
  minWidth: 216,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
  flexShrink: 0,
  height: '100%',
  boxSizing: 'border-box',
};

const sidebarNavStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '8px',
  overflowY: 'auto',
  flex: 1,
  minHeight: 0,
};

const sidebarDividerStyle: CSSProperties = {
  height: 1,
  margin: '6px 8px',
  background: 'var(--lk-border)',
};

const sidebarItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  padding: '9px 10px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 13,
  fontWeight: 550,
  cursor: 'pointer',
  textAlign: 'left',
  position: 'relative',
  transition: 'background 120ms ease, color 120ms ease',
};

const sidebarIconWrapStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 20,
  height: 20,
  flexShrink: 0,
  position: 'relative',
};

const sidebarBottomStyle: CSSProperties = {
  marginTop: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  paddingTop: 6,
};

const contentAreaStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
  // Transparent so the WorkspaceShell's decorative background shows through
  // behind the (solid) project cards, instead of a flat opaque fill.
  background: 'transparent',
};

function SidebarItem({
  icon,
  label,
  onClick,
  active,
  badge,
}: {
  icon: 'FolderOpen' | 'Search' | 'Bell' | 'Market' | 'Box' | 'User';
  label: string;
  onClick: () => void;
  active?: boolean;
  badge?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const style = hovered || active ? { ...sidebarItemStyle, background: 'var(--lk-accent-soft)', color: 'var(--lk-accent)' } : sidebarItemStyle;
  return (
    <button
      type="button"
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span style={sidebarIconWrapStyle}>
        <Icon name={icon} size="md" />
        {badge ? <InboxBadge /> : null}
      </span>
      <span className="lk-projects-sidebar-label">{label}</span>
    </button>
  );
}

function ProjectCard({
  name,
  isDefaultProject,
  onOpen,
  onOpenHarness,
  onPrefetch,
}: {
  name: string;
  isDefaultProject: boolean;
  onOpen: () => void;
  onOpenHarness: () => void;
  onPrefetch: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focusRing, setFocusRing] = useState(false);
  const baseStyle = hovered ? itemHoverStyle : itemStyle;
  // Keyboard focus shows a fixed, low-opacity ring via box-shadow (never a theme
  // accent border, which was leaking as a stark white outline). Mouse clicks do
  // not match :focus-visible, so clicking never leaves a ring.
  const style = focusRing ? { ...baseStyle, boxShadow: '0 0 0 2px rgba(120, 170, 255, 0.5)' } : baseStyle;
  return (
    <li style={{ position: 'relative' }}>
      <button
        type="button"
        style={style}
        onClick={onOpen}
        onMouseEnter={() => {
          setHovered(true);
          onPrefetch();
        }}
        onMouseLeave={() => setHovered(false)}
        onFocus={(event) => {
          onPrefetch();
          if (event.currentTarget.matches(':focus-visible')) setFocusRing(true);
        }}
        onBlur={() => setFocusRing(false)}
      >
        <span style={{ minWidth: 0, width: '100%', paddingRight: 26 }}>
          <span
            style={{
              display: 'block',
              fontSize: 14,
              fontWeight: 650,
              lineHeight: 1.4,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {name}
          </span>
          {isDefaultProject && (
            <span
              style={{
                display: 'block',
                marginTop: 2,
                color: 'var(--lk-fg-3)',
                fontSize: 12,
                lineHeight: 1.4,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Default Project
            </span>
          )}
        </span>
      </button>
      <Button
        variant="default"
        size="sm"
        iconOnly
        aria-label={uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')}
        title={uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')}
        onClick={(event) => {
          event.stopPropagation();
          onOpenHarness();
        }}
        onMouseEnter={onPrefetch}
        style={{
          ...glassSurfaceStyle('--lk-bg-2'),
          position: 'absolute',
          top: 10,
          right: 10,
          width: 26,
          height: 26,
          minWidth: 26,
          minHeight: 26,
          borderRadius: 6,
          boxShadow: 'none',
          color: 'var(--lk-fg-3)',
        }}
      >
        <Icon name="Settings" size="sm" />
      </Button>
    </li>
  );
}

function ProjectsSidebar({ view, onSelectView }: { view: ProjectsView; onSelectView: (view: ProjectsView) => void }) {
  return (
    <aside className="lk-projects-sidebar lk-glass-surface" style={sidebarStyle} aria-label={uiText('components.projects.2ae76d')}>
      <nav style={sidebarNavStyle} aria-label={uiText('components.projects.2ae76d')}>
        <SidebarItem icon="FolderOpen" label={uiText('components.projects.2ae76d')} onClick={() => onSelectView('projects')} active={view === 'projects'} />
        <SidebarItem
          icon="Bell"
          label={uiText('inbox.notifications.e9c967')}
          onClick={() => onSelectView('notifications')}
          active={view === 'notifications'}
          badge
        />
        <SidebarItem icon="Market" label="Marketplace" onClick={() => onSelectView('marketplace')} active={view === 'marketplace'} />
        <SidebarItem icon="Box" label="Console" onClick={() => onSelectView('console')} active={view === 'console'} />

        <div style={sidebarBottomStyle}>
          <div style={sidebarDividerStyle} />
          <SidebarItem icon="User" label={uiText('settings.profile.d197d5')} onClick={() => onSelectView('settings')} active={view === 'settings'} />
        </div>
      </nav>
    </aside>
  );
}

export function ProjectsListLayout() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const view = parseProjectsHubView(searchParams.get('view'));
  const settingsSection = parsePersonalSettingsSection(searchParams.get('section'));
  const consoleSectionParam = searchParams.get('section') ?? undefined;
  const consoleSection: ConsoleSectionId | undefined = isConsoleSectionId(consoleSectionParam) ? consoleSectionParam : undefined;

  useEffect(() => {
    if (authLoading || !isAuthenticated || !isAuthEnabled || importStartedRef.current) return;
    importStartedRef.current = true;
    void projectSyncOrchestrator
      .importRemoteProjects()
      .then(() => utils.projectRouter.queryProjects.invalidate())
      .catch(() => {
        importStartedRef.current = false;
      });
  }, [authLoading, isAuthenticated, isAuthEnabled, utils.projectRouter]);

  const sortedProjects = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return sortedProjects.filter((project) => {
      if (!normalized) return true;
      return [project.name, project.description, project.localFolderPath].filter(Boolean).join(' ').toLowerCase().includes(normalized);
    });
  }, [query, sortedProjects]);

  // Warm the workspace chunk + the project's own data on hover/focus so that by
  // the time the user clicks, the JS is parsed and the server request is already
  // in flight (instead of only firing after the chunk finishes loading).
  const prefetchProject = useCallback(
    (projectId: string) => {
      prefetchRouteChunk('projectWorkspace');
      prefetchRouteChunk('projectWork');
      void utils.projectRouter.queryProjectById.prefetch({ id: projectId });
      void utils.projectRouter.getProjectSyncState.prefetch({ projectId });
    },
    [utils],
  );

  const openProject = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      // Cover keyboard/touch clicks that never fire hover/focus prefetch.
      prefetchProject(projectId);
      navigate(projectWorkspacePath(projectId, 'work'), { state: { newProjectConversation: crypto.randomUUID() } });
    },
    [navigate, prefetchProject],
  );

  const openHarness = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      prefetchProject(projectId);
      navigate(projectWorkspacePath(projectId, 'harness'));
    },
    [navigate, prefetchProject],
  );

  const selectView = useCallback(
    (next: ProjectsView) => {
      navigate(projectsHubPath(next, next === 'settings' ? settingsSection : undefined));
    },
    [navigate, settingsSection],
  );

  const selectSettingsSection = useCallback(
    (section: PersonalSettingsSection) => {
      navigate(projectsHubPath('settings', section));
    },
    [navigate],
  );

  const selectConsoleSection = useCallback(
    (section: ConsoleSectionId) => {
      navigate(projectsHubPath('console', section));
    },
    [navigate],
  );

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      create.mutate(values, {
        onSuccess: (created) => {
          const discovery = created.harnessDiscovery;
          showSuccess(
            discovery?.status === 'pending_review'
              ? uiText('projects.project.created.harness.detected.at.review.the.import.5991a1', { value0: discovery.harnessPath })
              : discovery?.status === 'invalid'
                ? uiText('projects.project.created.the.discovered.lilka.is.invalid.and.was.2089d9')
                : uiText('projects.project.created.16ba6c'),
          );
          setCreateOpen(false);
          if (discovery?.status === 'pending_review' || discovery?.status === 'invalid') {
            writeLastActiveProjectId(created.id);
            navigate(`${projectWorkspacePath(created.id, 'harness')}/settings/general`);
          } else openProject(created.id);
        },
        onError: (err) => showError(err.message ?? uiText('projects.failed.to.create.project.4674e3')),
      });
    },
    [create, openProject, showError, showSuccess, navigate],
  );

  return (
    <WorkspaceShell>
      <ContentShell breadcrumbs={[uiText('components.projects.2ae76d')]} hideHeader title={uiText('components.projects.2ae76d')} constrainWidth={false}>
        <div style={layoutStyle}>
          <ProjectsSidebar view={view} onSelectView={selectView} />

          <div style={contentAreaStyle}>
            {view === 'notifications' ? (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
                <InboxPanel layout="page" />
              </div>
            ) : view === 'marketplace' ? (
              <MarketView />
            ) : view === 'console' ? (
              <ConsoleContent section={consoleSection} onSectionChange={selectConsoleSection} />
            ) : view === 'settings' ? (
              <SettingsContent section={settingsSection} onSectionChange={selectSettingsSection} />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 24px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: 'min(360px, 100%)' }}>
                  <label style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <span className="lk-sr-only">{uiText('chat.search.projects.6edafa')}</span>
                    <Icon name="Search" size="sm" style={{ position: 'absolute', top: 8, left: 9, color: 'var(--lk-fg-3)' }} />
                    <input
                      ref={searchInputRef}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={uiText('projects.search.projects.63db2a')}
                      style={{
                        ...glassSurfaceStyle('--lk-bg-2'),
                        width: '100%',
                        height: 32,
                        boxSizing: 'border-box',
                        padding: '0 10px 0 30px',
                        border: '1px solid var(--lk-border)',
                        borderRadius: 6,
                        color: 'var(--lk-fg)',
                        fontFamily: 'var(--lk-ff)',
                        fontSize: 12,
                      }}
                    />
                  </label>
                  <Button
                    variant="default"
                    size="sm"
                    iconOnly
                    aria-label={uiText('chat.new.project.77aee6')}
                    title={uiText('chat.new.project.77aee6')}
                    onClick={() => setCreateOpen(true)}
                    style={{
                      ...glassSurfaceStyle('--lk-bg-2'),
                      width: 32,
                      height: 32,
                      minWidth: 32,
                      minHeight: 32,
                      borderRadius: 6,
                      boxShadow: 'none',
                    }}
                  >
                    <Icon name="Plus" size="sm" />
                  </Button>
                </div>

                {isLoading ? (
                  <InlineStatus icon="Refresh">{uiText('projects.loading.projects.3a7212')}</InlineStatus>
                ) : isError ? (
                  <EmptyState
                    icon="Flag"
                    title={uiText('projects.could.not.load.projects.99fa0f')}
                    description={error?.message ?? uiText('projects.check.the.local.service.connection.and.try.loading.the.a159c2')}
                    density="inline"
                    tone="error"
                    role="alert"
                    actions={[
                      {
                        label: uiText('projects.reload.projects.1014be'),
                        variant: 'primary',
                        onClick: () => void refetch(),
                      },
                    ]}
                  />
                ) : (
                  <ul style={gridStyle} aria-label={uiText('projects.project.list.4c9664')}>
                    {filteredProjects.map((project) => {
                      const isDefaultProject = (project.description ?? '').startsWith('Default project');
                      return (
                        <ProjectCard
                          key={project.id}
                          name={project.name || uiText('components.unnamed.54e5aa')}
                          isDefaultProject={isDefaultProject}
                          onOpen={() => openProject(project.id)}
                          onOpenHarness={() => openHarness(project.id)}
                          onPrefetch={() => prefetchProject(project.id)}
                        />
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}
        <ToastRenderer toast={toast} hideToast={hideToast} />
      </ContentShell>
    </WorkspaceShell>
  );
}
