import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { t as uiText } from '@/client/lilka/i18n';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { ArchivedTasksPanel } from './ArchivedTasksPanel';
import { ProjectAgenciesPage } from './ProjectAgenciesPage';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkSidebarTopBar } from './WorkSidebarTopBar';
import { WorkspaceChangesView } from './WorkspaceChangesView';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';
import type { WorkSection } from './work-section';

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
  const { scope } = useActiveProject();
  const { codeSidebarHidden, workLeftSidebarHidden, setWorkConversationFocus } = useWorkspaceChrome();
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';
  const hasGitRepositories = (scope?.project.gitRepositories.length ?? 0) > 0;
  const isHomeProject = scope?.project.workspaceKind === 'home';
  const changesVisible = !codeSidebarHidden && !isHomeProject && hasGitRepositories;
  const filesVisible = !codeSidebarHidden && !changesVisible;
  const rightPanelVisible = changesVisible || filesVisible;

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

  // Publish the live left-sidebar width AND its right-edge x so the fixed titlebar
  // can center the project dropdown over a same-width block placed just outside the
  // sidebar. The sidebar is rendered inside the page (ChatSidebar / agencies list),
  // so we observe the workspace column and re-attach as it mounts/changes.
  const workspaceColumnRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    void activeSection;
    if (workLeftSidebarHidden) {
      // Sidebar hidden: fall back to the CSS default (the collapsed dropdown rule
      // uses a fixed left, not this var). Never write a literal 0px, which would
      // persist and push the archived pin off-screen.
      document.body.style.removeProperty('--lk-left-sidebar-w');
      return;
    }
    const column = workspaceColumnRef.current;
    if (!column) return;

    const publish = () => {
      const sidebar = column.querySelector<HTMLElement>('.lk-workspace-sidebar, [data-work-left-sidebar]');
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
      const sidebar = column.querySelector<HTMLElement>('.lk-workspace-sidebar, [data-work-left-sidebar]');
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
    // The sidebar can paint a frame after mount; measure again next frame.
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

  const handleSectionChange = useCallback(
    (nextSection: WorkSection) => {
      const next = new URLSearchParams(searchParams);
      if (nextSection === 'conversations') next.delete('view');
      else next.set('view', nextSection);
      if (nextSection !== 'archived') next.delete('archive');

      if (nextSection !== 'agencies') {
        next.delete('agency');
        next.delete('task');
      }
      if (nextSection === 'agencies') next.delete('conversation');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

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
    ) : (
      <WorkSidebarTopBar activeSection={activeSection} onSelectSection={handleSectionChange} />
    );

  return (
    <div
      className="lk-work-layout"
      data-conversation-focus={false}
      data-side-panel={changesVisible || filesVisible}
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
          <ArchivedTasksPanel sidebarHeader={sidebarHeader} />
        ) : activeSection === 'agencies' ? (
          <ProjectAgenciesPage hideContextNav sidebarHeader={sidebarHeader} />
        ) : (
          <ChatPage
            projectScope={scope}
            hideContextNav
            category={activeSection === 'archived' ? 'archived' : 'all'}
            openInLocalDraft={activeSection === 'conversations'}
            sidebarHeader={sidebarHeader}
          />
        )}
      </div>
      <SidebarSlide hidden={!rightPanelVisible} side="right" fluidWidth>
        {changesVisible ? (
          <ResizableChangesPanel key={scope.projectId} projectId={scope.projectId} showChangesOption={!isHomeProject} />
        ) : filesVisible ? (
          <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.files.panel.9bae71')} storageKey={FILES_PANEL_WIDTH_KEY}>
            {scope.project.localFolderPath ? (
              <WorkspaceFilesPanel
                key={scope.projectId}
                projectId={scope.projectId}
                localFolderPath={scope.project.localFolderPath}
                showChangesOption={!isHomeProject}
              />
            ) : (
              <p role="status" style={{ padding: 16 }}>
                {uiText('projects.configure.the.local.folder.in.the.project.s.harness.ab989a')}
              </p>
            )}
          </ResizableWorkSidePanel>
        ) : null}
      </SidebarSlide>
    </div>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
