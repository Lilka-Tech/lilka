import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveLilkaWebsiteUrl } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { GlobalCapturesView } from '@/client/lilka/features/ambient-capture/GlobalCapturesView';
import { ConsoleContent } from '@/client/lilka/features/console/ConsolePage';
import { type ConsoleSectionId, resolveConsoleSectionId } from '@/client/lilka/features/console/console-navigation';
import { MarketView } from '@/client/lilka/features/console/views/MarketView/MarketView';
import { HomePage } from '@/client/lilka/features/home/HomePage';
import { LilkagentSettings } from '@/client/lilka/features/home/LilkagentSettings';
import { useProjectActivity } from '@/client/lilka/features/inbox/useProjectActivity';
import { SettingsContent } from '@/client/lilka/features/settings/SettingsPage';
import {
  type HandoffSettingsTab,
  handoffSettingsPath,
  isLilkagentSettingsSection,
  lilkagentSettingsPath,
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
import {
  type ProjectsViewMode,
  projectHarnessPath,
  projectWorkspacePath,
  readPinnedProjectIds,
  readProjectsViewMode,
  resolveProjectWorkspaceResumePath,
  writeLastActiveProjectId,
  writePinnedProjectIds,
  writeProjectsViewMode,
} from '@/client/lilka/lib/projectWorkspaceStorage';
import { prefetchRouteChunk } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { NewProjectDialog } from './components/NewProjectDialog';
import styles from './ProjectsListLayout.module.css';
import { buildGroupedProjects, type ProjectCardViewModel } from './projectsListHelpers';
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
  item,
  viewMode,
  hasSavedLocation,
  onOpen,
  onOpenHarness,
  onTogglePin,
  onPrefetch,
  onPrefetchHarness,
}: {
  item: ProjectCardViewModel;
  viewMode: ProjectsViewMode;
  hasSavedLocation: boolean;
  onOpen: () => void;
  onOpenHarness: () => void;
  onTogglePin: () => void;
  onPrefetch: () => void;
  onPrefetchHarness: () => void;
}) {
  const { project, name, scope, activityLine, isRunning, unreadCount, isPinned } = item;
  const openLabel = hasSavedLocation ? uiText('projects.hub.action.resumeWorkspace') : uiText('projects.hub.action.openWorkspace');
  const pinLabel = isPinned ? uiText('projects.hub.action.unpin') : uiText('projects.hub.action.pin');
  const harnessLabel = uiText('projects.hub.action.openHarness');

  const cardClassName = viewMode === 'list' ? `lk-project-card ${styles.card} ${styles.cardList}` : `lk-project-card ${styles.card} ${styles.cardGrid}`;

  return (
    <li className={styles.cardItem}>
      <article className={cardClassName} data-testid={`project-card-${project.id}`} data-view-mode={viewMode} data-pinned={isPinned ? 'true' : 'false'}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <button
              type="button"
              className={styles.cardPrimaryAction}
              onClick={onOpen}
              onMouseEnter={onPrefetch}
              onFocus={onPrefetch}
              aria-label={`${name}${isRunning ? `, ${uiText('projects.switcher.running')}` : ''}${unreadCount > 0 ? `, ${uiText('projects.switcher.unread', { count: unreadCount })}` : ''}`}
            >
              <span className={styles.cardName}>{name}</span>
            </button>
            {isRunning || unreadCount > 0 ? (
              <span className={styles.itemIndicators}>
                {isRunning ? (
                  <span
                    className={styles.runningSpinner}
                    data-testid={`project-card-running-${project.id}`}
                    title={uiText('projects.switcher.running')}
                    aria-hidden="true"
                  />
                ) : null}
                {unreadCount > 0 ? (
                  <span
                    className={styles.unreadCount}
                    data-testid={`project-card-unread-${project.id}`}
                    title={uiText('projects.switcher.unread', { count: unreadCount })}
                    aria-hidden="true"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>

          {viewMode === 'grid' ? (
            <div className={styles.cardHeaderEnd}>
              {isPinned ? (
                <span className={styles.pinnedMark} aria-hidden="true" title={uiText('projects.hub.section.pinned')}>
                  <Icon name="Pin" size="sm" />
                </span>
              ) : null}
              <div className={styles.cardActions}>
                <button
                  type="button"
                  className={styles.actionButton}
                  onClick={onOpen}
                  onMouseEnter={onPrefetch}
                  onFocus={onPrefetch}
                  aria-label={`${openLabel}: ${name}`}
                  title={openLabel}
                  data-testid={`project-action-open-${project.id}`}
                >
                  <Icon name="Arrow" size="sm" />
                </button>
                <button
                  type="button"
                  className={styles.actionButton}
                  onClick={onOpenHarness}
                  onMouseEnter={onPrefetchHarness}
                  onFocus={onPrefetchHarness}
                  aria-label={`${harnessLabel}: ${name}`}
                  title={harnessLabel}
                  data-testid={`project-action-harness-${project.id}`}
                >
                  <Icon name="Settings" size="sm" />
                </button>
                <button
                  type="button"
                  className={isPinned ? `${styles.actionButton} ${styles.actionButtonPinned}` : styles.actionButton}
                  onClick={onTogglePin}
                  aria-pressed={isPinned}
                  aria-label={`${pinLabel}: ${name}`}
                  title={pinLabel}
                  data-testid={`project-action-pin-${project.id}`}
                >
                  <Icon name="Pin" size="sm" />
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <p className={styles.cardScope} title={scope.title} data-testid={`project-card-scope-${project.id}`}>
          {scope.label}
        </p>

        <p className={styles.cardActivity} data-testid={`project-card-activity-${project.id}`}>
          {activityLine}
        </p>

        {viewMode === 'list' ? (
          <div className={styles.cardListEnd}>
            {isPinned ? (
              <span className={styles.pinnedMark} aria-hidden="true" title={uiText('projects.hub.section.pinned')}>
                <Icon name="Pin" size="sm" />
              </span>
            ) : null}
            <div className={styles.cardActions}>
              <button
                type="button"
                className={styles.actionButton}
                onClick={onOpen}
                onMouseEnter={onPrefetch}
                onFocus={onPrefetch}
                aria-label={`${openLabel}: ${name}`}
                title={openLabel}
                data-testid={`project-action-open-${project.id}`}
              >
                <Icon name="Arrow" size="sm" />
              </button>
              <button
                type="button"
                className={styles.actionButton}
                onClick={onOpenHarness}
                onMouseEnter={onPrefetchHarness}
                onFocus={onPrefetchHarness}
                aria-label={`${harnessLabel}: ${name}`}
                title={harnessLabel}
                data-testid={`project-action-harness-${project.id}`}
              >
                <Icon name="Settings" size="sm" />
              </button>
              <button
                type="button"
                className={isPinned ? `${styles.actionButton} ${styles.actionButtonPinned}` : styles.actionButton}
                onClick={onTogglePin}
                aria-pressed={isPinned}
                aria-label={`${pinLabel}: ${name}`}
                title={pinLabel}
                data-testid={`project-action-pin-${project.id}`}
              >
                <Icon name="Pin" size="sm" />
              </button>
            </div>
          </div>
        ) : null}
      </article>
    </li>
  );
}

function ProjectsSidebar({
  view,
  homeSettingsOpen,
  onSelectView,
  onOpenLilkagentSettings,
}: {
  view: ProjectsView;
  homeSettingsOpen: boolean;
  onSelectView: (view: ProjectsView) => void;
  onOpenLilkagentSettings: () => void;
}) {
  const lilkagentSettingsLabel = uiText('configCard.section.lilkagent');

  return (
    <aside className={`lk-projects-sidebar lk-glass-surface ${styles.sidebar}`} aria-label={uiText('components.projects.2ae76d')}>
      <nav className={styles.sidebarNav} aria-label={uiText('components.projects.2ae76d')}>
        <div className={styles.sidebarItemRow}>
          <SidebarItem icon="Chat" label={uiText('home.title')} onClick={() => onSelectView('home')} active={view === 'home' && !homeSettingsOpen} />
          <button
            type="button"
            className={homeSettingsOpen ? `${styles.sidebarItemAction} ${styles.sidebarItemActionActive}` : styles.sidebarItemAction}
            onClick={onOpenLilkagentSettings}
            aria-label={lilkagentSettingsLabel}
            title={lilkagentSettingsLabel}
            aria-current={homeSettingsOpen ? 'page' : undefined}
            data-testid="sidebar-lilkagent-settings"
          >
            <Icon name="Settings" size="sm" />
          </button>
        </div>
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
  const [viewMode, setViewMode] = useState<ProjectsViewMode>(() => readProjectsViewMode());
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedProjectIds());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rawViewParam = searchParams.get('view');
  const legacyNotificationsRedirect = rawViewParam === 'notifications';
  const requestedView = parseProjectsHubView(rawViewParam);
  const legacySettingsRedirect = requestedView === 'settings' ? resolveLegacySettingsRedirect(searchParams.get('section')) : null;
  const legacyConsoleUpdatesRedirect = requestedView === 'console' && searchParams.get('section') === 'updates' ? personalSettingsPath('execution') : null;
  const view = requestedView;
  const homeSettingsOpen = view === 'home' && isLilkagentSettingsSection(searchParams.get('section'));
  const settingsSection = parsePersonalSettingsSection(searchParams.get('section'));
  const handoffSettingsTab = parseHandoffSettingsTab(searchParams.get('tab'));
  const consoleSectionParam = searchParams.get('section') ?? undefined;
  const consoleSection: ConsoleSectionId | undefined = resolveConsoleSectionId(consoleSectionParam) ?? undefined;
  const usageProjectParam = searchParams.get('project') ?? undefined;
  const marketplaceCategory = searchParams.get('category') ?? searchParams.get('section') ?? undefined;

  const isProjectsView = view === 'projects';
  const { byProjectId: activityByProjectId } = useProjectActivity(isProjectsView);
  const projectsCatalogQuery = trpc.projectRouter.readProjectsCatalog?.useQuery?.(undefined, {
    enabled: isProjectsView,
    staleTime: 30_000,
  });
  const initializeHarnessMutation = trpc.harnessRouter?.initialize?.useMutation?.();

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

  const catalogSubprojectsByProjectId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const entry of projectsCatalogQuery?.data?.projects ?? []) {
      if (entry.id && entry.subprojects.length > 0) {
        map.set(entry.id, entry.subprojects);
      }
    }
    return map;
  }, [projectsCatalogQuery?.data?.projects]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const groupedProjects = useMemo(
    () =>
      buildGroupedProjects({
        projects,
        activityByProjectId,
        pinnedIds: pinnedSet,
        query,
        catalogSubprojectsByProjectId,
      }),
    [activityByProjectId, catalogSubprojectsByProjectId, pinnedSet, projects, query],
  );

  const handleSetViewMode = useCallback((next: ProjectsViewMode) => {
    setViewMode(next);
    writeProjectsViewMode(next);
  }, []);

  const togglePinProject = useCallback((projectId: string) => {
    setPinnedIds((current) => {
      const exists = current.includes(projectId);
      const next = exists ? current.filter((id) => id !== projectId) : [projectId, ...current];
      writePinnedProjectIds(next);
      return next;
    });
  }, []);

  // Warm the workspace chunk + the project's own data on hover/focus so that by
  // the time the user clicks, the JS is parsed and the server request is already
  // in flight (instead of only firing after the chunk finishes loading).
  const prefetchProject = useCallback(
    (projectId: string) => {
      const target = resolveProjectWorkspaceResumePath(projectId);
      prefetchRouteChunk('projectWorkspace');
      prefetchRouteChunk(target.path.includes('/harness') ? 'harness' : 'projectWork');
      void utils.projectRouter.queryProjectById.prefetch({ id: projectId });
      void utils.projectRouter.getProjectSyncState.prefetch({ projectId });
    },
    [utils],
  );

  const prefetchProjectHarness = useCallback(
    (projectId: string) => {
      prefetchRouteChunk('projectWorkspace');
      prefetchRouteChunk('harness');
      void utils.projectRouter.queryProjectById.prefetch({ id: projectId });
      void utils.projectRouter.getProjectSyncState.prefetch({ projectId });
    },
    [utils],
  );

  const openProject = useCallback(
    (projectId: string, options?: { fresh?: boolean }) => {
      writeLastActiveProjectId(projectId);
      prefetchProject(projectId);
      if (options?.fresh) {
        navigate(projectWorkspacePath(projectId, 'work'), {
          state: { newProjectConversation: crypto.randomUUID() },
        });
        return;
      }
      const target = resolveProjectWorkspaceResumePath(projectId);
      if (target.hasSavedThreadOrTab) {
        navigate(target.path);
      } else {
        navigate(target.path, {
          state: { newProjectConversation: crypto.randomUUID() },
        });
      }
    },
    [navigate, prefetchProject],
  );

  const openProjectHarness = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      prefetchProjectHarness(projectId);
      navigate(projectHarnessPath(projectId));
    },
    [navigate, prefetchProjectHarness],
  );

  const selectView = useCallback(
    (next: ProjectsView) => {
      navigate(projectsHubPath(next, next === 'settings' ? settingsSection : undefined));
    },
    [navigate, settingsSection],
  );

  const openLilkagentSettings = useCallback(() => {
    navigate(lilkagentSettingsPath());
  }, [navigate]);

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
      const { initializeHarness, ...createPayload } = values;
      return new Promise<void>((resolve, reject) =>
        create.mutate(createPayload, {
          onSuccess: async (created) => {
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

            let harnessInitialized = false;
            if (initializeHarness && created.localFolderPath && !autoAdopted && initializeHarnessMutation) {
              try {
                await initializeHarnessMutation.mutateAsync({ projectId: created.id });
                harnessInitialized = true;
                void Promise.all([
                  utils.projectRouter.queryProjects.invalidate(),
                  utils.projectRouter.queryProjectById.invalidate({ id: created.id }),
                  utils.harnessRouter.status.invalidate({ id: created.id }),
                ]);
              } catch (initError) {
                toast.error(
                  uiText('projects.hub.toast.harnessInitFailed', {
                    reason: initError instanceof Error ? initError.message : String(initError),
                  }),
                );
              }
            }

            const needsHarnessReview = !autoAdopted && !harnessInitialized && (discovery?.status === 'pending_review' || discovery?.status === 'invalid');
            if (harnessInitialized) {
              toast.success(uiText('projects.hub.toast.harnessInitialized'));
            } else {
              toast.success(
                needsHarnessReview && discovery?.status === 'pending_review'
                  ? uiText('projects.project.created.harness.detected.at.review.the.import.5991a1', { value0: discovery.harnessPath })
                  : discovery?.status === 'invalid'
                    ? uiText('projects.project.created.the.discovered.lilka.is.invalid.and.was.2089d9')
                    : uiText('projects.project.created.16ba6c'),
              );
            }
            resolve();
            setCreateOpen(false);
            if (needsHarnessReview) {
              writeLastActiveProjectId(created.id);
              navigate(`${projectWorkspacePath(created.id, 'harness')}/resources/general`);
            } else openProject(created.id, { fresh: true });
          },
          onError: (err) => {
            toast.error(err.message ?? uiText('projects.failed.to.create.project.4674e3'));
            reject(err);
          },
        }),
      );
    },
    [create, initializeHarnessMutation, navigate, openProject, toast, utils],
  );

  const hasPrioritySections = groupedProjects.pinned.length > 0 || groupedProjects.active.length > 0;
  const listClassName = viewMode === 'list' ? styles.list : styles.grid;

  const renderSection = (id: 'pinned' | 'active' | 'all', title: string, items: ProjectCardViewModel[], showHeading: boolean) => {
    if (items.length === 0) return null;
    return (
      <section className={styles.section} data-testid={`projects-section-${id}`} aria-label={title}>
        {showHeading ? (
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>{title}</h2>
            <span className={styles.sectionCount}>{items.length}</span>
          </div>
        ) : null}
        <ul className={listClassName} aria-label={showHeading ? title : uiText('projects.project.list.4c9664')}>
          {items.map((item) => {
            const resumeTarget = resolveProjectWorkspaceResumePath(item.project.id);
            return (
              <ProjectCard
                key={item.project.id}
                item={item}
                viewMode={viewMode}
                hasSavedLocation={resumeTarget.hasSavedThreadOrTab}
                onOpen={() => openProject(item.project.id)}
                onOpenHarness={() => openProjectHarness(item.project.id)}
                onTogglePin={() => togglePinProject(item.project.id)}
                onPrefetch={() => prefetchProject(item.project.id)}
                onPrefetchHarness={() => prefetchProjectHarness(item.project.id)}
              />
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <WorkspaceShell surface={view}>
      <ContentShell
        breadcrumbs={[uiText('components.projects.2ae76d')]}
        hideHeader
        title={
          view === 'home'
            ? homeSettingsOpen
              ? uiText('configCard.section.lilkagent')
              : uiText('home.title')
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
          <ProjectsSidebar view={view} homeSettingsOpen={homeSettingsOpen} onSelectView={selectView} onOpenLilkagentSettings={openLilkagentSettings} />

          <div className={styles.contentArea}>
            {view === 'home' ? (
              homeSettingsOpen ? (
                <LilkagentSettings onBackToChat={() => selectView('home')} />
              ) : (
                <HomePage />
              )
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
                <div className={styles.toolbar}>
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

                  <div className={styles.toolbarControls}>
                    <fieldset className={styles.viewToggle} aria-label={uiText('projects.hub.view.aria')}>
                      <button
                        type="button"
                        className={viewMode === 'grid' ? `${styles.viewToggleButton} ${styles.viewToggleButtonActive}` : styles.viewToggleButton}
                        aria-pressed={viewMode === 'grid'}
                        onClick={() => handleSetViewMode('grid')}
                        data-testid="projects-view-grid"
                      >
                        <Icon name="Grid" size="sm" aria-hidden="true" />
                        <span>{uiText('projects.hub.view.grid')}</span>
                      </button>
                      <button
                        type="button"
                        className={viewMode === 'list' ? `${styles.viewToggleButton} ${styles.viewToggleButtonActive}` : styles.viewToggleButton}
                        aria-pressed={viewMode === 'list'}
                        onClick={() => handleSetViewMode('list')}
                        data-testid="projects-view-list"
                      >
                        <Icon name="List" size="sm" aria-hidden="true" />
                        <span>{uiText('projects.hub.view.list')}</span>
                      </button>
                    </fieldset>

                    <button
                      type="button"
                      className={styles.addProjectButton}
                      aria-label={uiText('projects.hub.addAction.aria')}
                      title={uiText('projects.hub.addAction.aria')}
                      onClick={() => setCreateOpen(true)}
                      data-testid="projects-add-button"
                    >
                      <Icon name="Plus" size="sm" aria-hidden="true" />
                      <span>{uiText('projects.hub.addAction')}</span>
                    </button>
                  </div>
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
                ) : projects.length === 0 ? (
                  <EmptyState
                    icon="FolderPlus"
                    title={uiText('projects.hub.empty.title')}
                    description={uiText('projects.hub.empty.description')}
                    density="inline"
                    actions={[
                      {
                        label: uiText('projects.hub.addAction'),
                        variant: 'primary',
                        onClick: () => setCreateOpen(true),
                      },
                    ]}
                  />
                ) : groupedProjects.total === 0 ? (
                  <EmptyState
                    icon="Search"
                    title={uiText('projects.hub.emptySearch.title')}
                    description={uiText('projects.hub.emptySearch.description', { query: query.trim() })}
                    density="inline"
                    actions={[
                      {
                        label: uiText('projects.hub.emptySearch.clear'),
                        variant: 'secondary',
                        onClick: () => {
                          setQuery('');
                          searchInputRef.current?.focus();
                        },
                      },
                    ]}
                  />
                ) : (
                  <div className={styles.sectionsStack}>
                    {renderSection('pinned', uiText('projects.hub.section.pinned'), groupedProjects.pinned, true)}
                    {renderSection('active', uiText('projects.hub.section.active'), groupedProjects.active, true)}
                    {renderSection('all', uiText('projects.hub.section.all'), groupedProjects.other, hasPrioritySections)}
                  </div>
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
