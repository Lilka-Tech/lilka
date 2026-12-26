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
import { Inline } from '@/client/lilka/components/ui/layout';
import { resolveLilkaWebsiteUrl } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { GlobalCapturesView } from '@/client/lilka/features/ambient-capture/GlobalCapturesView';
import { ConsoleContent } from '@/client/lilka/features/console/ConsolePage';
import { type ConsoleSectionId, resolveConsoleSectionId } from '@/client/lilka/features/console/console-navigation';
import { MarketView } from '@/client/lilka/features/console/views/MarketView/MarketView';
import { HomePage } from '@/client/lilka/features/home/HomePage';
import { SettingsContent } from '@/client/lilka/features/settings/SettingsPage';
import {
  type HandoffSettingsTab,
  handoffSettingsPath,
  type PersonalSettingsSection,
  type ProjectsHubView,
  parseHandoffSettingsTab,
  parsePersonalSettingsSection,
  parseProjectsHubView,
  personalSettingsPath,
  projectsHubPath,
  resolveLegacySettingsRedirect,
} from '@/client/lilka/features/settings/settings-navigation';
import { UsageView } from '@/client/lilka/features/usage/UsageView';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { HomeUpdateButton } from '@/client/lilka/layouts/AutoUpdateNotice/HomeUpdateButton';
import { openExternalUrl } from '@/client/lilka/lib/electron';
import { OPEN_NOTIFICATIONS_POPOVER_EVENT } from '@/client/lilka/lib/events';
import { useOrderedProjects } from '@/client/lilka/lib/projectOrderStorage';
import { projectWorkspacePath, writeLastActiveProjectId } from '@/client/lilka/lib/projectWorkspaceStorage';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { NewProjectDialog } from './components/NewProjectDialog';
import styles from './ProjectsListLayout.module.css';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

type ProjectsView = ProjectsHubView;

function SidebarItem({
  icon,
  label,
  onClick,
  active,
}: {
  icon: 'FolderOpen' | 'Search' | 'Bell' | 'Market' | 'Box' | 'User' | 'Chat' | 'Settings' | 'Activity' | 'Web' | 'Mic' | 'Zap';
  label: string;
  onClick: () => void;
  active?: boolean;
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
      </span>
      <span className="lk-projects-sidebar-label">{label}</span>
    </button>
  );
}

function ProjectCard({
  name,
  draggable,
  isDragging,
  isDropTarget,
  onOpen,
  onPrefetch,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  name: string;
  draggable?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  onOpen: () => void;
  onPrefetch: () => void;
  onDragStart?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragOver?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDrop?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragEnd?: () => void;
}) {
  const cardItemClass = [styles.cardItem, isDragging ? styles.cardItemDragging : '', isDropTarget ? styles.cardItemDropTarget : ''].filter(Boolean).join(' ');
  return (
    <li className={cardItemClass} draggable={draggable} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onDragEnd={onDragEnd}>
      <button type="button" className={`lk-project-card ${styles.item}`} onClick={onOpen} onMouseEnter={onPrefetch} onFocus={onPrefetch}>
        <span className={styles.cardButtonInner}>
          <span className={styles.cardName}>{name}</span>
        </span>
      </button>
    </li>
  );
}

function ProjectsSidebar({ view, onSelectView }: { view: ProjectsView; onSelectView: (view: ProjectsView) => void }) {
  return (
    <aside className={`lk-projects-sidebar lk-glass-surface ${styles.sidebar}`} aria-label={uiText('components.projects.2ae76d')}>
      <nav className={styles.sidebarNav} aria-label={uiText('components.projects.2ae76d')}>
        <SidebarItem icon="Chat" label={uiText('home.title')} onClick={() => onSelectView('home')} active={view === 'home'} />
        <SidebarItem icon="FolderOpen" label={uiText('components.projects.2ae76d')} onClick={() => onSelectView('projects')} active={view === 'projects'} />
        <SidebarItem icon="Market" label="Marketplace" onClick={() => onSelectView('marketplace')} active={view === 'marketplace'} />
        <SidebarItem icon="Activity" label={uiText('usage.nav.usage')} onClick={() => onSelectView('usage')} active={view === 'usage'} />
        <SidebarItem icon="Box" label="Console" onClick={() => onSelectView('console')} active={view === 'console'} />

        <div className={styles.sidebarBottom}>
          <HomeUpdateButton />
          <div className={styles.sidebarDivider} />
          <SidebarItem icon="Web" label={uiText('home.website')} onClick={() => void openExternalUrl(resolveLilkaWebsiteUrl())} />
          <SidebarItem icon="Settings" label={uiText('chat.settings.cfe85a')} onClick={() => onSelectView('settings')} active={view === 'settings'} />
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
  const rawViewParam = searchParams.get('view');
  const legacyNotificationsRedirect = rawViewParam === 'notifications';
  const requestedView = parseProjectsHubView(rawViewParam);
  const legacySettingsRedirect = requestedView === 'settings' ? resolveLegacySettingsRedirect(searchParams.get('section')) : null;
  const legacyConsoleUpdatesRedirect = requestedView === 'console' && searchParams.get('section') === 'updates' ? personalSettingsPath('execution') : null;
  const view = requestedView;
  const settingsSection = parsePersonalSettingsSection(searchParams.get('section'));
  const handoffSettingsTab = parseHandoffSettingsTab(searchParams.get('tab'));
  const consoleSectionParam = searchParams.get('section') ?? undefined;
  const consoleSection: ConsoleSectionId | undefined = resolveConsoleSectionId(consoleSectionParam) ?? undefined;
  const usageProjectParam = searchParams.get('project') ?? undefined;
  const marketplaceCategory = searchParams.get('category') ?? searchParams.get('section') ?? undefined;

  useEffect(() => {
    if (legacyNotificationsRedirect) {
      navigate('/projects', { replace: true });
      window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_POPOVER_EVENT));
    } else if (legacySettingsRedirect) navigate(legacySettingsRedirect, { replace: true });
    else if (legacyConsoleUpdatesRedirect) navigate(legacyConsoleUpdatesRedirect, { replace: true });
  }, [legacyConsoleUpdatesRedirect, legacyNotificationsRedirect, legacySettingsRedirect, navigate]);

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

  const { orderedProjects: sortedProjects, reorderProjects } = useOrderedProjects(projects);
  const [draggingProjectId, setDraggingProjectId] = useState<string | null>(null);
  const [dropTargetProjectId, setDropTargetProjectId] = useState<string | null>(null);
  const canDragReorder = !query.trim() && sortedProjects.length > 1;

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
      navigate(projectWorkspacePath(projectId, 'work'), {
        state: { newProjectConversation: crypto.randomUUID() },
      });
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

  const selectHandoffTab = useCallback(
    (tab: HandoffSettingsTab) => {
      navigate(handoffSettingsPath(tab), { replace: true });
    },
    [navigate],
  );

  const selectConsoleSection = useCallback(
    (section: ConsoleSectionId) => {
      navigate(projectsHubPath('console', section));
    },
    [navigate],
  );

  const selectUsageProject = useCallback(
    (projectId: string | undefined) => {
      navigate(projectsHubPath('usage', projectId));
    },
    [navigate],
  );

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      return new Promise<void>((resolve, reject) =>
        create.mutate(values, {
          onSuccess: (created) => {
            const discovery = created.harnessDiscovery;
            const autoAdopted = created.harnessAdoptionStatus === 'adopted';
            if (autoAdopted) {
              void Promise.all([
                utils.projectRouter.queryProjectById.invalidate({ id: created.id }),
                utils.agentRouter.queryAgentsByIds.invalidate(),
                utils.agentRouter.queryAgentsByProject.invalidate({ projectId: created.id }),
                utils.lineRouter.queryLinesByIds.invalidate(),
                utils.lineRouter.queryLinesByProject.invalidate({ projectId: created.id }),
                utils.conversationRouter.queryConversations.invalidate({ projectId: created.id }),
                utils.taskRouter.queryTasks.invalidate({ projectId: created.id }),
                utils.harnessRouter.status.invalidate({ id: created.id }),
              ]);
            }
            const needsHarnessReview = !autoAdopted && (discovery?.status === 'pending_review' || discovery?.status === 'invalid');
            toast.success(
              needsHarnessReview && discovery?.status === 'pending_review'
                ? uiText('projects.project.created.harness.detected.at.review.the.import.5991a1', { value0: discovery.harnessPath })
                : discovery?.status === 'invalid'
                  ? uiText('projects.project.created.the.discovered.lilka.is.invalid.and.was.2089d9')
                  : uiText('projects.project.created.16ba6c'),
            );
            resolve();
            setCreateOpen(false);
            if (needsHarnessReview) {
              writeLastActiveProjectId(created.id);
              navigate(`${projectWorkspacePath(created.id, 'harness')}/resources/general`);
            } else openProject(created.id);
          },
          onError: (err) => {
            toast.error(err.message ?? uiText('projects.failed.to.create.project.4674e3'));
            reject(err);
          },
        }),
      );
    },
    [create, openProject, toast, navigate, utils],
  );

  return (
    <WorkspaceShell surface={view}>
      <ContentShell
        breadcrumbs={[uiText('components.projects.2ae76d')]}
        hideHeader
        title={
          view === 'home'
            ? uiText('home.title')
            : view === 'settings'
              ? uiText('chat.settings.cfe85a')
              : view === 'usage'
                ? uiText('usage.nav.usage')
                : view === 'console'
                  ? 'Console'
                  : view === 'marketplace'
                    ? 'Marketplace'
                    : uiText('components.projects.2ae76d')
        }
        constrainWidth={false}
      >
        <div className={styles.layout}>
          <ProjectsSidebar view={view} onSelectView={selectView} />

          <div className={styles.contentArea}>
            {view === 'home' ? (
              <HomePage />
            ) : view === 'captures' ? (
              <GlobalCapturesView />
            ) : view === 'usage' ? (
              <UsageView selectedProject={usageProjectParam} onSelectProject={selectUsageProject} />
            ) : view === 'console' ? (
              <ConsoleContent section={consoleSection} onSectionChange={selectConsoleSection} />
            ) : view === 'settings' ? (
              <SettingsContent
                section={settingsSection}
                onSectionChange={selectSettingsSection}
                handoffTab={handoffSettingsTab}
                onHandoffTabChange={selectHandoffTab}
              />
            ) : view === 'marketplace' ? (
              <MarketView initialCategory={marketplaceCategory} />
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
                      return (
                        <ProjectCard
                          key={project.id}
                          name={project.name || uiText('components.unnamed.54e5aa')}
                          draggable={canDragReorder}
                          isDragging={draggingProjectId === project.id}
                          isDropTarget={dropTargetProjectId === project.id}
                          onOpen={() => openProject(project.id)}
                          onPrefetch={() => prefetchProject(project.id)}
                          onDragStart={(event) => {
                            if (!canDragReorder) return;
                            setDraggingProjectId(project.id);
                            event.dataTransfer?.setData('text/plain', project.id);
                            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragOver={(event) => {
                            if (!canDragReorder || !draggingProjectId || draggingProjectId === project.id) return;
                            event.preventDefault();
                            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                            setDropTargetProjectId(project.id);
                          }}
                          onDrop={(event) => {
                            if (!canDragReorder) return;
                            event.preventDefault();
                            const sourceId = draggingProjectId || event.dataTransfer?.getData('text/plain') || '';
                            if (sourceId && sourceId !== project.id) {
                              const sourceIdx = sortedProjects.findIndex((p) => p.id === sourceId);
                              const targetIdx = sortedProjects.findIndex((p) => p.id === project.id);
                              reorderProjects(sourceId, project.id, sourceIdx < targetIdx ? 'after' : 'before');
                            }
                            setDraggingProjectId(null);
                            setDropTargetProjectId(null);
                          }}
                          onDragEnd={() => {
                            setDraggingProjectId(null);
                            setDropTargetProjectId(null);
                          }}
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
