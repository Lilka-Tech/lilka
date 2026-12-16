import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useOptionalWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { t as uiText } from '@/client/lilka/i18n';
import { projectLineTaskPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { projectHasGitWorkspace } from '../projectGitWorkspace';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';
import type { WorkSection } from './work-section';
import { WorkConversationIndexHostProvider } from './workConversationIndexHostContext';

// Only the DAG monitor pane is embedded in the work center (never the full
// ProjectAgenciesPage, whose own shell + sidebar + width-sync effects break the
// chat layout). This keeps the agency workflow a lightweight, self-contained view.
const AgencyKanbanMonitorPane = lazy(() =>
  import('../components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js').then((module) => ({ default: module.AgencyKanbanMonitorPane })),
);
const AgencyConversationExecutionPanel = lazy(() =>
  import('@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.js').then((module) => ({
    default: module.AgencyConversationExecutionPanel,
  })),
);

const FILES_PANEL_WIDTH_KEY = 'lilka:work:filesPanelWidth';

function workSectionFromLocation(pathname: string, requestedView: string | null): WorkSection {
  if (pathname.split('/').filter(Boolean)[2] === 'agencies') return 'agencies';
  if (requestedView === 'agencies') return requestedView;
  return 'conversations';
}

export function ProjectWorkPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const { codeSidebarHidden, workLeftSidebarHidden, setWorkConversationFocus, setCodeSidebarHidden } = useWorkspaceChrome();
  const workspacePreferences = useOptionalWorkspacePreferences();
  const showGitTab = workspacePreferences?.preferences.workShowGitTab ?? true;
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const hasGitRepositories = projectHasGitWorkspace(scope?.project);
  const isHomeProject = scope?.project.workspaceKind === 'home';
  // The agency opened by the task panel's eye icon (view=agencies&agency=<id>).
  // Resolve against the project's linked agencies so an unknown/stale id falls
  // back to the first linked agency instead of rendering an empty workflow.
  const requestedAgencyId = searchParams.get('agency');
  const activeTaskId = searchParams.get('task');
  const activeAgencyId = useMemo(() => {
    const linked = scope?.linkedAgencies ?? [];
    if (requestedAgencyId && linked.some((agency) => agency.id === requestedAgencyId)) return requestedAgencyId;
    return linked[0]?.id ?? null;
  }, [requestedAgencyId, scope?.linkedAgencies]);
  const activeAgencyName = useMemo(
    () => scope?.linkedAgencies.find((agency) => agency.id === activeAgencyId)?.name ?? null,
    [activeAgencyId, scope?.linkedAgencies],
  );
  // An unavailable inspection must not remove the diff entry. The changes
  // panel can show the query error and retry when the server recovers.
  const showChangesOption = showGitTab && !isHomeProject && (hasGitRepositories || scope?.project.workspaceKind === 'unconfigured');
  // The right "Visão do painel lateral" is always present on the chat surface
  // (collapsible only via the right dock / codeSidebarHidden). It hosts the
  // conversations section by default plus files/terminal/etc.
  const rightPanelVisible = !codeSidebarHidden;
  useEffect(() => {
    if (activeSection === 'agencies' || searchParams.has('task')) setCodeSidebarHidden(false);
  }, [activeSection, searchParams, setCodeSidebarHidden]);

  // Publish whether the right side panel is present so the titlebar can dock the
  // Home/Recordings actions to the right edge when there is no panel to center over.
  useEffect(() => {
    document.body.dataset.workRightPanel = rightPanelVisible ? 'true' : 'false';
    return () => {
      delete document.body.dataset.workRightPanel;
    };
  }, [rightPanelVisible]);

  // The removed focus mode must not keep legacy installs trapped with hidden panels.
  useEffect(() => setWorkConversationFocus(false), [setWorkConversationFocus]);

  // Publish the live chat-index width AND its right-edge x so the fixed titlebar
  // can center the project dropdown over a same-width block placed just outside the
  // index. The index is rendered inside the page (chat conversation list), so we
  // observe the workspace column and re-attach as it mounts/changes.
  const workspaceColumnRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    void activeSection;
    if (workLeftSidebarHidden) {
      // Index hidden: fall back to the CSS default (the collapsed dropdown rule
      // uses a fixed left, not this var). Never write a literal 0px, which would
      // persist and push the project selector off-screen.
      document.body.style.removeProperty('--lk-left-sidebar-w');
      return;
    }
    const column = workspaceColumnRef.current;
    if (!column) return;

    const publish = () => {
      const sidebar = column.querySelector<HTMLElement>('.lk-workspace-sidebar, [data-work-left-sidebar], [data-chat-conversation-index]');
      const rect = sidebar?.getBoundingClientRect();
      const width = rect ? Math.round(rect.width) : 0;
      // Keep the CSS default (288px) until a real positive width is measured, so
      // the dropdown never anchors off a 0 value.
      if (width <= 0) return;
      document.body.style.setProperty('--lk-left-sidebar-w', `${width}px`);
    };

    const sizeObserver = new ResizeObserver(publish);
    let observedSidebar: HTMLElement | null = null;
    const attach = () => {
      const sidebar = column.querySelector<HTMLElement>('.lk-workspace-sidebar, [data-work-left-sidebar], [data-chat-conversation-index]');
      if (sidebar && sidebar !== observedSidebar) {
        if (observedSidebar) sizeObserver.unobserve(observedSidebar);
        sizeObserver.observe(sidebar);
        observedSidebar = sidebar;
      }
      publish();
    };

    const treeObserver = new MutationObserver(attach);
    treeObserver.observe(column, { childList: true, subtree: true });
    sizeObserver.observe(column);
    attach();
    // The index can paint a frame after mount; measure again next frame.
    const raf = requestAnimationFrame(attach);
    window.addEventListener('resize', publish);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', publish);
      sizeObserver.disconnect();
      treeObserver.disconnect();
      document.body.style.removeProperty('--lk-left-sidebar-w');
    };
  }, [workLeftSidebarHidden, activeSection]);

  useWorkCtrlTShortcut(Boolean(scope));

  if (!scope) return null;

  return (
    <WorkspaceShell surface="work">
      <WorkConversationIndexHostProvider>
        <div
          className="lk-work-layout"
          data-conversation-focus={false}
          data-side-panel={rightPanelVisible}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <div
            ref={workspaceColumnRef}
            className="lk-work-layout__workspace"
            style={{
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {activeAgencyId && activeTaskId ? (
              <Suspense
                fallback={
                  <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }} role="status">
                    {uiText('projects.loading.agency.workflow.015530')}
                  </div>
                }
              >
                <AgencyConversationExecutionPanel
                  key={`${activeAgencyId}:${activeTaskId}`}
                  agencyId={activeAgencyId}
                  agencyName={activeAgencyName}
                  linkedTaskId={activeTaskId}
                  projectId={scope.projectId}
                />
              </Suspense>
            ) : activeSection === 'agencies' && activeAgencyId ? (
              // The task panel's eye icon navigates here (view=agencies). Render ONLY
              // the self-contained DAG monitor (not the full ProjectAgenciesPage) so
              // the chat layout and shared sidebar width are never disturbed.
              <Suspense
                fallback={
                  <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }} role="status">
                    {uiText('projects.loading.agency.workflow.015530')}
                  </div>
                }
              >
                <AgencyKanbanMonitorPane
                  key={activeAgencyId}
                  agencyId={activeAgencyId}
                  projectId={scope.projectId}
                  onSelectTask={(taskId) => navigate(projectLineTaskPath(scope.projectId, activeAgencyId, taskId))}
                />
              </Suspense>
            ) : (
              // Chat is the central protagonist. Its conversation index now lives
              // INSIDE the right "Visão do painel lateral" as the `conversations`
              // section (conversationListPlacement='external' portals the list
              // into that section), rather than a separate SidebarSlide.
              <ChatPage projectScope={scope} hideContextNav embeddedInWorkShell category="all" openInLocalDraft conversationListPlacement="external" />
            )}
          </div>
          <SidebarSlide hidden={!rightPanelVisible} side="right" fluidWidth>
            {
              // Chat surface: the unified panel owns the conversations section
              // (the chat list is portaled here) alongside lines/tasks/files/terminal/etc.
              <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.files.panel.9bae71')} storageKey={FILES_PANEL_WIDTH_KEY}>
                <WorkspaceFilesPanel
                  key={scope.projectId}
                  projectId={scope.projectId}
                  localFolderPath={scope.project.localFolderPath ?? ''}
                  showChangesOption={showChangesOption}
                  showConversationsOption
                  showTasksOption={!isHomeProject}
                  defaultAgencyId={scope.linkedAgencies[0]?.id ?? null}
                />
              </ResizableWorkSidePanel>
            }
          </SidebarSlide>
        </div>
      </WorkConversationIndexHostProvider>
    </WorkspaceShell>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
