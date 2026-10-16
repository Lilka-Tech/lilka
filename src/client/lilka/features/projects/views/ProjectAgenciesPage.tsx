import {
  type CSSProperties,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShellOrFrame } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { useProjectAgencySelection } from '@/client/lilka/features/projects/hooks/useProjectAgencySelection';
import { projectHarnessPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import {
  isWorkSidebarRail,
  normalizeWorkSidebarWidth,
  SIDEBAR_RAIL_MIN_WIDTH,
  WORK_SIDEBAR_MAX_WIDTH,
} from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';

// Task execution and history are intentionally deferred. This leaves the
// project navigation responsive while the active agency is being resolved.
const AgencyKanbanMonitorPane = lazy(() =>
  import('@/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js').then((module) => ({
    default: module.AgencyKanbanMonitorPane,
  })),
);
const AgencyTaskHistoryModal = lazy(() =>
  import('@/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.js').then((module) => ({
    default: module.AgencyTaskHistoryModal,
  })),
);

// --- Context Nav categories ---

type AgencyContext = 'agencies' | 'archived';

const AGENCY_CONTEXTS: ContextNavItem[] = [{ id: 'agencies', label: uiText('components.agencies.24a882'), icon: 'Agency' }];

const ARCHIVED_CONTEXTS: ContextNavItem[] = [{ id: 'archived', label: uiText('components.archived.5b73be'), icon: 'Archive' }];
const AGENCIES_LIST_MIN_WIDTH = SIDEBAR_RAIL_MIN_WIDTH;
const TASK_FORM_MIN_WIDTH = 360;

export function clampAgenciesListWidth(value: number, containerWidth: number): number {
  const containerMax = Math.max(AGENCIES_LIST_MIN_WIDTH, containerWidth - TASK_FORM_MIN_WIDTH);
  // Honour the shared sidebar ceiling so Conversations and Agencies agree on the
  // upper bound and switching sections never rewrites the persisted width.
  const maxWidth = Math.min(containerMax, WORK_SIDEBAR_MAX_WIDTH);
  return Math.min(maxWidth, Math.max(AGENCIES_LIST_MIN_WIDTH, Math.round(value)));
}

// --- Styles ---

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

const monitorLoadingStyle: CSSProperties = {
  ...emptyStyle,
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
};

const agencyListStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '8px 8px 10px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const agencyListRailStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '8px 0 10px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 4,
};

const managementStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  background: 'var(--lk-bg-2)',
};

// --- Helpers ---

interface TaskHistorySelection {
  taskId: string;
  taskLabel: string;
  agencyId: string;
  agencyName: string;
}

const EMPTY_AGENCIES: never[] = [];

// --- Component ---

export interface ProjectAgenciesPageProps {
  hideContextNav?: boolean;
  archived?: boolean;
  sidebarHeader?: ReactNode;
  embeddedInWorkShell?: boolean;
}

export function ProjectAgenciesPage({ hideContextNav = false, archived, sidebarHeader, embeddedInWorkShell = false }: ProjectAgenciesPageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projectId, scope, isProjectLoading, isEntitiesLoading } = useActiveProject();
  const { toast, hideToast } = useToast();
  const { agenciesSidebarHidden, workLeftSidebarHidden, sidebarWidths, setSidebarWidth } = useWorkspaceChrome();
  const { mode } = useAppMode();
  // Inside the project work layout (hideContextNav), the unified left-sidebar
  // toggle owns visibility; standalone usage keeps its own agenciesSidebarHidden.
  const leftSidebarHidden = hideContextNav ? workLeftSidebarHidden : agenciesSidebarHidden;
  // Share the left-sidebar width with the Conversations sidebar (WorkspaceSidebar
  // reads the same sidebarWidths[mode]) so switching sections never resizes it.
  // Use the same default (288) as WorkspaceSidebar so an unset state matches.
  // Clamp to the shared ceiling so this value and the locally-clamped
  // `agenciesListWidth` converge — otherwise the two width-sync effects below
  // would ping-pong forever (Maximum update depth) when a wider width is stored.
  const sharedSidebarWidth = Math.min(WORK_SIDEBAR_MAX_WIDTH, Math.max(AGENCIES_LIST_MIN_WIDTH, sidebarWidths[mode] ?? 288));

  const linkedAgencies = scope?.linkedAgencies ?? EMPTY_AGENCIES;
  const [activeContext, setActiveContext] = useState<AgencyContext>('agencies');
  const { activeAgencyId, selectAgency } = useProjectAgencySelection(
    projectId,
    linkedAgencies.map((agency) => agency.id),
  );
  const [historyTask, setHistoryTask] = useState<TaskHistorySelection | null>(null);
  const [search, setSearch] = useState('');
  const [agenciesListWidth, setAgenciesListWidth] = useState(sharedSidebarWidth);
  const [resizingAgenciesList, setResizingAgenciesList] = useState(false);
  // Rail mode for the agencies list: dragged down to (or near) its minimum, the
  // list becomes a narrow column of dots to mirror the Conversations rail.
  const agenciesRail = isWorkSidebarRail(agenciesListWidth);
  const managementRef = useRef<HTMLElement | null>(null);
  const agenciesResizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const isArchived = archived ?? activeContext === 'archived';

  const resizeContainerWidth = useCallback(() => managementRef.current?.getBoundingClientRect().width ?? window.innerWidth, []);

  useEffect(() => {
    if (!resizingAgenciesList) return;
    const handleMove = (event: PointerEvent) => {
      const start = agenciesResizeStartRef.current;
      if (!start) return;
      setAgenciesListWidth(clampAgenciesListWidth(start.width + event.clientX - start.x, resizeContainerWidth()));
    };
    const handleUp = () => {
      agenciesResizeStartRef.current = null;
      setResizingAgenciesList(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setAgenciesListWidth((current) => normalizeWorkSidebarWidth(current, AGENCIES_LIST_MIN_WIDTH, WORK_SIDEBAR_MAX_WIDTH));
    };
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizeContainerWidth, resizingAgenciesList]);

  useEffect(() => {
    const handleWindowResize = () => setAgenciesListWidth((current) => clampAgenciesListWidth(current, resizeContainerWidth()));
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [resizeContainerWidth]);

  useEffect(() => {
    if (resizingAgenciesList) return;
    // Persist to the shared sidebar width so Conversations and Agencies stay in
    // sync and switching sections never resizes the sidebar.
    setSidebarWidth(mode, agenciesListWidth);
  }, [agenciesListWidth, resizingAgenciesList, mode, setSidebarWidth]);

  // Adopt external changes to the shared width (e.g. resized from Conversations)
  // while not actively dragging here.
  useEffect(() => {
    if (resizingAgenciesList) return;
    setAgenciesListWidth((current) => (current === sharedSidebarWidth ? current : sharedSidebarWidth));
  }, [sharedSidebarWidth, resizingAgenciesList]);

  const startAgenciesResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      agenciesResizeStartRef.current = { x: event.clientX, width: agenciesListWidth };
      setResizingAgenciesList(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [agenciesListWidth],
  );

  const resizeAgenciesWithKeyboard = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Home') {
        event.preventDefault();
        setAgenciesListWidth(AGENCIES_LIST_MIN_WIDTH);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setAgenciesListWidth(clampAgenciesListWidth(Number.POSITIVE_INFINITY, resizeContainerWidth()));
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 16 : -16;
      setAgenciesListWidth((current) => clampAgenciesListWidth(current + delta, resizeContainerWidth()));
    },
    [resizeContainerWidth],
  );

  useEffect(() => {
    const taskId = searchParams.get('task');
    if (!taskId || !activeAgencyId) {
      setHistoryTask(null);
      return;
    }
    const agency = linkedAgencies.find((item) => item.id === activeAgencyId);
    setHistoryTask((current) =>
      current?.taskId === taskId && current.agencyId === activeAgencyId && current.agencyName === agency?.name
        ? current
        : {
            taskId,
            taskLabel: `Task ${taskId.slice(0, 8)}`,
            agencyId: activeAgencyId,
            agencyName: agency?.name ?? uiText('components.agency.0a20ba'),
          },
    );
  }, [activeAgencyId, linkedAgencies, searchParams]);

  const handleSelectAgency = useCallback(
    (agencyId: string) => {
      selectAgency(agencyId);
      setHistoryTask(null);
    },
    [selectAgency],
  );

  const handleSelectTask = useCallback(
    (_taskId: string, card: StepExecutionCardData) => {
      if (!activeAgencyId) return;
      const agency = linkedAgencies.find((item) => item.id === activeAgencyId);
      setHistoryTask({
        taskId: card.taskId,
        taskLabel: card.taskLabel,
        agencyId: activeAgencyId,
        agencyName: agency?.name ?? uiText('components.agency.0a20ba'),
      });
      const next = new URLSearchParams(searchParams);
      next.set('task', card.taskId);
      setSearchParams(next, { replace: false });
    },
    [activeAgencyId, linkedAgencies, searchParams, setSearchParams],
  );

  const handleCloseTaskHistory = useCallback(() => {
    setHistoryTask(null);
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Context nav counts
  const contextsWithCounts = useMemo(
    () =>
      AGENCY_CONTEXTS.map((ctx) => ({
        ...ctx,
        count: ctx.id === 'agencies' ? linkedAgencies.length : undefined,
      })),
    [linkedAgencies.length],
  );

  // Filtered agencies for the explorer
  const filteredAgencies = useMemo(() => {
    if (!search.trim()) return linkedAgencies;
    const term = search.toLowerCase();
    return linkedAgencies.filter((a) => a.name.toLowerCase().includes(term));
  }, [linkedAgencies, search]);
  if (isProjectLoading) {
    return (
      <WorkspaceShellOrFrame embedded={embeddedInWorkShell}>
        <div style={{ ...mainStyle, alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon="Refresh"
            title={uiText('projects.loading.project.agencies.d11653')}
            description={uiText('components.preparing.workflows.linked.to.the.harness.2cc3ed')}
            density="fill"
            role="status"
          />
        </div>
      </WorkspaceShellOrFrame>
    );
  }

  return (
    <WorkspaceShellOrFrame embedded={embeddedInWorkShell}>
      {/* Column 1 — Context Nav */}
      {!hideContextNav && (
        <ContextNav
          items={contextsWithCounts}
          footerItems={ARCHIVED_CONTEXTS}
          activeId={activeContext}
          onSelect={(id) => setActiveContext(id as AgencyContext)}
          ariaLabel={uiText('projects.agency.context.e4ffbc')}
        />
      )}

      <main ref={managementRef} style={managementStyle} aria-label={uiText('projects.linked.agencies.and.operational.workflow.ef85e8')}>
        <SidebarSlide hidden={leftSidebarHidden} side="left" fluidWidth>
          <section
            data-work-left-sidebar
            data-rail={agenciesRail ? 'true' : undefined}
            style={{
              width: agenciesListWidth,
              minWidth: AGENCIES_LIST_MIN_WIDTH,
              flexShrink: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            aria-label={uiText('projects.linked.agencies.d20415')}
          >
            {sidebarHeader ? <div style={{ flexShrink: 0 }}>{sidebarHeader}</div> : null}
            <div style={agenciesRail ? agencyListRailStyle : agencyListStyle} role="listbox" aria-label={uiText('projects.linked.agencies.d20415')}>
              {isEntitiesLoading ? (
                <div
                  style={{ padding: '8px 4px', display: 'flex', flexDirection: 'column', gap: 8 }}
                  role="status"
                  aria-label={uiText('agencies.loading.agencies.e52f9b')}
                >
                  {[1, 2, 3].map((i) => (
                    <div key={i} style={{ height: 40, borderRadius: 6, background: 'var(--lk-bg-3)', animation: 'pulse 1.5s ease-in-out infinite' }} />
                  ))}
                </div>
              ) : filteredAgencies.length === 0 && !search.trim() ? (
                <div style={{ padding: '18px 10px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5, textAlign: 'center' }}>
                  {uiText('projects.no.agencies.linked.to.this.project.1a80c9')}
                </div>
              ) : filteredAgencies.length === 0 ? (
                <div style={{ padding: '18px 10px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5, textAlign: 'center' }}>
                  {uiText('projects.no.agencies.found.for.4b5c73')}
                  {search}".
                </div>
              ) : (
                filteredAgencies.map((agency) =>
                  agenciesRail ? (
                    <button
                      key={agency.id}
                      type="button"
                      className="lk-conv-item lk-conv-item--rail"
                      role="option"
                      aria-selected={agency.id === activeAgencyId}
                      aria-label={agency.name}
                      title={agency.name}
                      data-active={agency.id === activeAgencyId ? 'true' : undefined}
                      data-kind="worktree"
                      onClick={() => handleSelectAgency(agency.id)}
                    >
                      <span className="lk-conv-item__dot" aria-hidden="true" />
                    </button>
                  ) : (
                    <ResourceListItem
                      key={agency.id}
                      id={agency.id}
                      name={agency.name}
                      description={agency.description}
                      isActive={agency.id === activeAgencyId}
                      onSelect={handleSelectAgency}
                      icon="Agency"
                      badges={agency.steps?.length ? [uiText('projects.steps.cb235a', { value0: agency.steps.length })] : undefined}
                    />
                  ),
                )
              )}
            </div>
            {!agenciesRail && (
              <div
                style={{
                  flexShrink: 0,
                  borderTop: '1px solid var(--lk-border)',
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  background: 'var(--lk-bg-2)',
                }}
              >
                <div style={{ position: 'relative' }}>
                  <Icon
                    name="Search"
                    size="sm"
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={uiText('projects.search.agencies.4b1e12')}
                    aria-label={uiText('projects.search.agencies.4b1e12')}
                    style={{ ...inputStyle, paddingLeft: 32, width: '100%', boxSizing: 'border-box', fontSize: 12 }}
                  />
                </div>
              </div>
            )}
          </section>
        </SidebarSlide>
        {!leftSidebarHidden ? (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
            <div
              role="separator"
              tabIndex={0}
              aria-label={uiText('projects.resize.agency.list.and.workflow.6185b7')}
              aria-orientation="vertical"
              aria-valuemin={AGENCIES_LIST_MIN_WIDTH}
              aria-valuemax={Math.max(AGENCIES_LIST_MIN_WIDTH, resizeContainerWidth() - TASK_FORM_MIN_WIDTH)}
              aria-valuenow={agenciesListWidth}
              aria-valuetext={uiText('projects.pixels.for.the.agency.list.cdc69b', { value0: agenciesListWidth })}
              onPointerDown={startAgenciesResize}
              onKeyDown={resizeAgenciesWithKeyboard}
              style={{
                width: 10,
                marginInline: -5,
                flexShrink: 0,
                zIndex: 5,
                cursor: 'col-resize',
                background: resizingAgenciesList
                  ? 'linear-gradient(to right, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)'
                  : 'linear-gradient(to right, transparent 4px, var(--lk-border) 4px, var(--lk-border) 5px, transparent 5px)',
              }}
            />
          </>
        ) : null}
        <section
          data-work-main
          style={{
            flex: 1,
            minWidth: leftSidebarHidden ? 0 : TASK_FORM_MIN_WIDTH,
            minHeight: 0,
            display: 'flex',
            position: 'relative',
            background: 'var(--lk-bg)',
          }}
          aria-label={uiText('projects.selected.agency.workflow.35f895')}
        >
          {isEntitiesLoading && linkedAgencies.length === 0 ? (
            <div style={emptyStyle}>
              <EmptyState
                icon="Refresh"
                title={uiText('agencies.loading.agencies.e52f9b')}
                description={uiText('projects.preparing.workflows.linked.to.the.project.23af8a')}
                density="fill"
                role="status"
              />
            </div>
          ) : linkedAgencies.length === 0 ? (
            <div style={emptyStyle}>
              <EmptyState
                icon="Agency"
                title={uiText('projects.no.linked.agencies.ff8a85')}
                description={uiText('projects.link.agencies.to.the.project.in.harness.to.run.dd83bc')}
                density="fill"
                role="status"
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button variant="primary" size="sm" leftIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => navigate(projectHarnessPath(projectId))}>
                    {uiText('projects.open.harness.5aa775')}
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    leftIcon={<Icon name="Paperclip" size="sm" />}
                    onClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-agencies' }))}
                  >
                    {uiText('projects.link.agency.5d0ba7')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Icon name="Tool" size="sm" />}
                    onClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-agencies' }))}
                  >
                    {uiText('projects.open.workshop.ff20b8')}
                  </Button>
                </div>
              </EmptyState>
            </div>
          ) : activeAgencyId ? (
            <Suspense
              fallback={
                <div style={monitorLoadingStyle} role="status">
                  {uiText('projects.loading.agency.workflow.015530')}
                </div>
              }
            >
              <AgencyKanbanMonitorPane
                key={activeAgencyId}
                agencyId={activeAgencyId}
                projectId={projectId}
                archived={isArchived}
                showTaskForm={!isArchived}
                onSelectTask={handleSelectTask}
              />
            </Suspense>
          ) : (
            <div style={emptyStyle}>
              <EmptyState
                icon="Agency"
                title={uiText('projects.select.an.agency.a6aab5')}
                description={uiText('projects.choose.an.agency.from.the.list.to.view.its.ea8979')}
                density="fill"
                role="status"
              />
            </div>
          )}
          {/* When embedded in the Work shell, the right side panel (AgencyTasksPanel) owns the
              task view. Rendering it here too would open the same task in both the center and the
              right panel, so the center inline history is reserved for standalone usage. */}
          {!embeddedInWorkShell && historyTask && historyTask.agencyId === activeAgencyId && historyTask.taskId === searchParams.get('task') ? (
            <Suspense fallback={null}>
              <AgencyTaskHistoryModal
                isOpen
                inline
                archivedView={isArchived}
                agencyId={historyTask.agencyId}
                agencyName={historyTask.agencyName}
                taskId={historyTask.taskId}
                taskLabel={historyTask.taskLabel}
                projectId={projectId}
                onClose={handleCloseTaskHistory}
              />
            </Suspense>
          ) : null}
        </section>
      </main>

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </WorkspaceShellOrFrame>
  );
}
