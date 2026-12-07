import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { ConsoleContent } from '@/client/lilka/features/console/ConsolePage';
import { type ConsoleSectionId, isConsoleSectionId } from '@/client/lilka/features/console/console-navigation';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { InboxPanel } from '@/client/lilka/features/inbox/InboxPanel';
import { SettingsContent } from '@/client/lilka/features/settings/SettingsPage';
import {
  legacyVoiceSettingsPath,
  type PersonalSettingsSection,
  type ProjectsHubView,
  parsePersonalSettingsSection,
  parseProjectsHubView,
  projectsHubPath,
} from '@/client/lilka/features/settings/settings-navigation';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath, writeLastActiveProjectId } from '@/client/lilka/lib/projectWorkspaceStorage';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './ProjectsListLayout.module.css';

type ProjectsView = ProjectsHubView;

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
  return (
    <button
      type="button"
      className={hovered || active ? `${styles.sidebarItem} ${styles.sidebarItemActive}` : styles.sidebarItem}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span className={styles.sidebarIconWrap}>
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
  return (
    <li className={styles.cardItem}>
      <button type="button" className={`lk-project-card ${styles.item}`} onClick={onOpen} onMouseEnter={onPrefetch} onFocus={onPrefetch}>
        <span className={styles.cardButtonInner}>
          <span className={styles.cardName}>{name}</span>
          {isDefaultProject && (
            <Text as="span" size={12} tone="muted" leading={1.4} className={styles.cardDefaultLabel}>
              Default Project
            </Text>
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
        className={styles.manageButton}
      >
        <Icon name="Settings" size="sm" />
      </Button>
    </li>
  );
}

function ProjectsSidebar({ view, onSelectView }: { view: ProjectsView; onSelectView: (view: ProjectsView) => void }) {
  return (
    <aside className={`lk-projects-sidebar lk-glass-surface ${styles.sidebar}`} aria-label={uiText('components.projects.2ae76d')}>
      <nav className={styles.sidebarNav} aria-label={uiText('components.projects.2ae76d')}>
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

        <div className={styles.sidebarBottom}>
          <div className={styles.sidebarDivider} />
          <SidebarItem icon="User" label={uiText('settings.profile.d197d5')} onClick={() => onSelectView('settings')} active={view === 'settings'} />
        </div>
      </nav>
    </aside>
  );
}

export function ProjectsListLayout() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useAppToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const requestedView = parseProjectsHubView(searchParams.get('view'));
  const legacyVoicePath = requestedView === 'settings' ? legacyVoiceSettingsPath(searchParams.get('section')) : null;
  const view = legacyVoicePath ? 'console' : requestedView;
  const settingsSection = parsePersonalSettingsSection(searchParams.get('section'));
  const consoleSectionParam = legacyVoicePath ? 'transcription' : (searchParams.get('section') ?? undefined);
  const consoleSection: ConsoleSectionId | undefined = isConsoleSectionId(consoleSectionParam) ? consoleSectionParam : undefined;

  useEffect(() => {
    if (legacyVoicePath) navigate(legacyVoicePath, { replace: true });
  }, [legacyVoicePath, navigate]);

  // Marketplace used to be embedded in the hub; keep old links working by
  // redirecting them to the standalone surface.
  useEffect(() => {
    if (requestedView === 'marketplace') navigate('/marketplace', { replace: true });
  }, [requestedView, navigate]);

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
      // Marketplace is a standalone surface; the hub item links to it instead of
      // embedding a fourth navigation column inside the hub.
      if (next === 'marketplace') {
        navigate('/marketplace');
        return;
      }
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
      return new Promise<void>((resolve, reject) =>
        create.mutate(values, {
          onSuccess: (created) => {
            const discovery = created.harnessDiscovery;
            toast.success(
              discovery?.status === 'pending_review'
                ? uiText('projects.project.created.harness.detected.at.review.the.import.5991a1', { value0: discovery.harnessPath })
                : discovery?.status === 'invalid'
                  ? uiText('projects.project.created.the.discovered.lilka.is.invalid.and.was.2089d9')
                  : uiText('projects.project.created.16ba6c'),
            );
            resolve();
            setCreateOpen(false);
            if (discovery?.status === 'pending_review' || discovery?.status === 'invalid') {
              writeLastActiveProjectId(created.id);
              navigate(`${projectWorkspacePath(created.id, 'harness')}/settings/general`);
            } else openProject(created.id);
          },
          onError: (err) => {
            toast.error(err.message ?? uiText('projects.failed.to.create.project.4674e3'));
            reject(err);
          },
        }),
      );
    },
    [create, openProject, toast, navigate],
  );

  return (
    <WorkspaceShell>
      <ContentShell
        breadcrumbs={[uiText('components.projects.2ae76d')]}
        hideHeader
        title={
          view === 'settings'
            ? uiText('settings.personal.settings.50603a')
            : view === 'notifications'
              ? uiText('inbox.notifications.e9c967')
              : view === 'console'
                ? 'Console'
                : view === 'marketplace'
                  ? 'Marketplace'
                  : uiText('components.projects.2ae76d')
        }
        constrainWidth={false}
      >
        <div className={styles.layout}>
          {/* One rail at a time: inside a hub view the view owns its navigation. */}
          {view === 'projects' ? <ProjectsSidebar view={view} onSelectView={selectView} /> : null}

          <div className={styles.contentArea}>
            {view === 'notifications' ? (
              <Stack className={styles.navFill}>
                <InboxPanel layout="page" />
              </Stack>
            ) : view === 'console' ? (
              <ConsoleContent section={consoleSection} onSectionChange={selectConsoleSection} />
            ) : view === 'settings' ? (
              <SettingsContent section={settingsSection} onSectionChange={selectSettingsSection} />
            ) : (
              <div className={styles.projectsArea}>
                <Inline gap={8} align="center" className={styles.searchInline}>
                  <label className={styles.searchLabel}>
                    <span className="lk-sr-only">{uiText('chat.search.projects.6edafa')}</span>
                    <Icon name="Search" size="sm" className={styles.searchIcon} />
                    <input
                      ref={searchInputRef}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={uiText('projects.search.projects.63db2a')}
                      className={styles.searchInput}
                    />
                  </label>
                  <Button
                    variant="default"
                    size="sm"
                    iconOnly
                    aria-label={uiText('chat.new.project.77aee6')}
                    title={uiText('chat.new.project.77aee6')}
                    onClick={() => setCreateOpen(true)}
                    className={styles.newProjectButton}
                  >
                    <Icon name="Plus" size="sm" />
                  </Button>
                </Inline>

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
                  <ul className={styles.grid} aria-label={uiText('projects.project.list.4c9664')}>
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
      </ContentShell>
    </WorkspaceShell>
  );
}
