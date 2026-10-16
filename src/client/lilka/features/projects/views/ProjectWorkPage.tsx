import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { t as uiText } from '@/client/lilka/i18n';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { projectHasGitWorkspace } from '../projectGitWorkspace';
import { projectAgencyTaskPath } from '../projectWorkspaceStorage';
import { ArchivedTasksPanel } from './ArchivedTasksPanel';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkspaceChangesView } from './WorkspaceChangesView';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';
import type { WorkSection } from './work-section';
import { WorkConversationIndexHostProvider } from './workConversationIndexHostContext';

// Only the DAG monitor pane is embedded in the work center (never the full
// ProjectAgenciesPage, whose own shell + sidebar + width-sync effects break the
// chat layout). This keeps the agency workflow a lightweight, self-contained view.
const AgencyKanbanMonitorPane = lazy(() =>
  import('../components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js').then((module) => ({ default: module.AgencyKanbanMonitorPane })),
);

const CHANGES_PANEL_WIDTH_KEY = 'lilka:work:changesPanelWidth';
const FILES_PANEL_WIDTH_KEY = 'lilka:work:filesPanelWidth';

function ResizableChangesPanel({ projectId, showChangesOption }: { projectId: string; showChangesOption: boolean }) {
  return (
    <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.changes.panel.370dd6')} storageKey={CHANGES_PANEL_WIDTH_KEY}>
      <WorkspaceChangesView projectId={projectId} showChangesOption={showChangesOption} />
    </ResizableWorkSidePanel>
  );
}

function workSectionFromLocation(pathname: string, requestedView: string | null): WorkSection {
  if (pathname.split('/').filter(Boolean)[2] === 'agencies') return 'agencies';
  if (requestedView === 'agencies' || requestedView === 'archived') return requestedView;
  return 'conversations';
}

export function ProjectWorkPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const { codeSidebarHidden, workLeftSidebarHidden, setWorkConversationFocus, setCodeSidebarHidden } = useWorkspaceChrome();
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';
  const hasGitRepositories = projectHasGitWorkspace(scope?.project);
  const isHomeProject = scope?.project.workspaceKind === 'home';
  // The agency opened by the task panel's eye icon (view=agencies&agency=<id>).
  // Resolve against the project's linked agencies so an unknown/stale id falls
  // back to the first linked agency instead of rendering an empty workflow.
  const requestedAgencyId = searchParams.get('agency');
  const activeAgencyId = useMemo(() => {
    const linked = scope?.linkedAgencies ?? [];
    if (requestedAgencyId && linked.some((agency) => agency.id === requestedAgencyId)) return requestedAgencyId;
    return linked[0]?.id ?? null;
  }, [requestedAgencyId, scope?.linkedAgencies]);
  // An unavailable inspection must not remove the diff entry. The changes
  // panel can show the query error and retry when the server recovers.
  const showChangesOption = !isHomeProject && (hasGitRepositories || scope?.project.workspaceKind === 'unconfigured');
  const changesVisible = !codeSidebarHidden && showChangesOption;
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
      // persist and push the archived pin off-screen.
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
      // the dropdown and archived pin never anchor off a 0 value.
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

  const handleArchiveTypeChange = useCallback(
    (nextType: BrokerArchiveType) => {
      const next = new URLSearchParams(searchParams);
      next.set('view', 'archived');
      if (nextType === 'conversations') next.delete('archive');
      else next.set('archive', nextType);
      next.delete('conversation');
      next.delete('task');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  useWorkCtrlTShortcut(Boolean(scope));

  if (!scope) return null;

  const sidebarHeader =
    activeSection === 'archived' ? (
      // Archived has its own nav (the conversations/tasks switch), so we drop the
      // Work-areas segmented control and only keep the titlebar-height band spacer.
      <div className="lk-work-sidebar-topbar">
        <div className="lk-work-sidebar-topbar__band" aria-hidden="true" />
        <div style={{ padding: '0 8px 8px' }}>
          <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} />
        </div>
      </div>
    ) : null;

  return (
    <WorkspaceShell>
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
            {activeSection === 'archived' && archiveType === 'tasks' ? (
              <ArchivedTasksPanel embeddedInWorkShell sidebarHeader={sidebarHeader} />
            ) : activeSection === 'agencies' && activeAgencyId ? (
              // The task panel's eye icon navigates here (view=agencies). Render ONLY
              // the self-contained DAG monitor (not the full ProjectAgenciesPage) so
              // the chat layout and shared sidebar width are never disturbed.
              <Suspense
                fallback={
                  <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 12.5 }} role="status">
                    {uiText('projects.loading.agency.workflow.015530')}
                  </div>
                }
              >
                <AgencyKanbanMonitorPane
                  key={activeAgencyId}
                  agencyId={activeAgencyId}
                  projectId={scope.projectId}
                  onSelectTask={(taskId) => navigate(projectAgencyTaskPath(scope.projectId, activeAgencyId, taskId))}
                />
              </Suspense>
            ) : (
              // Chat is the central protagonist. Its conversation index now lives
              // INSIDE the right "Visão do painel lateral" as the `conversations`
              // section (conversationListPlacement='external' portals the list
              // into that section), rather than a separate SidebarSlide.
              <ChatPage
                projectScope={scope}
                hideContextNav
                embeddedInWorkShell
                category={activeSection === 'archived' ? 'archived' : 'all'}
                openInLocalDraft={activeSection !== 'archived'}
                sidebarHeader={sidebarHeader}
                conversationListPlacement="external"
              />
            )}
          </div>
          <SidebarSlide hidden={!rightPanelVisible} side="right" fluidWidth>
            {activeSection === 'archived' ? (
              changesVisible ? (
                <ResizableChangesPanel key={scope.projectId} projectId={scope.projectId} showChangesOption={showChangesOption} />
              ) : (
                <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.files.panel.9bae71')} storageKey={FILES_PANEL_WIDTH_KEY}>
                  <WorkspaceFilesPanel
                    key={scope.projectId}
                    projectId={scope.projectId}
                    localFolderPath={scope.project.localFolderPath ?? ''}
                    showChangesOption={showChangesOption}
                  />
                </ResizableWorkSidePanel>
              )
            ) : (
              // Chat surface: the unified panel owns the conversations section
              // (the chat list is portaled here) alongside files/terminal/etc.
              <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.files.panel.9bae71')} storageKey={FILES_PANEL_WIDTH_KEY}>
                <WorkspaceFilesPanel
                  key={scope.projectId}
                  projectId={scope.projectId}
                  localFolderPath={scope.project.localFolderPath ?? ''}
                  showChangesOption={showChangesOption}
                  showConversationsOption
                />
              </ResizableWorkSidePanel>
            )}
          </SidebarSlide>
        </div>
      </WorkConversationIndexHostProvider>
    </WorkspaceShell>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
