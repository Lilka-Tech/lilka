import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useOptionalWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { UniversalSelectionCommentLayer } from '@/client/lilka/features/chat/components/SelectionComment/UniversalSelectionCommentLayer';
import { registerSideChatPanelActivator } from '@/client/lilka/features/chat/sideChatTargets';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { projectHasGitWorkspace } from '../projectGitWorkspace';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';
import type { WorkSection } from './work-section';
import { useOpenWorkPanel } from './workAuxiliaryNavigation';
import { WorkConversationIndexHostProvider } from './workConversationIndexHostContext';

const FILES_PANEL_WIDTH_KEY = 'lilka:work:filesPanelWidth';

function workSectionFromLocation(pathname: string, requestedView: string | null): WorkSection {
  if (pathname.split('/').filter(Boolean)[2] === 'agencies') return 'agencies';
  if (requestedView === 'agencies') return requestedView;
  return 'conversations';
}

export function ProjectWorkPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { scope } = useActiveProject();
  const { codeSidebarHidden, workLeftSidebarHidden, setWorkConversationFocus, setCodeSidebarHidden } = useWorkspaceChrome();
  const workspacePreferences = useOptionalWorkspacePreferences();
  const showGitTab = workspacePreferences?.preferences.workShowGitTab ?? true;
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const hasGitRepositories = projectHasGitWorkspace(scope?.project);
  const isHomeProject = scope?.project.workspaceKind === 'home';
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

  // Register a top-level side-chat panel activator so sending a selection comment
  // to an existing or new side chat automatically expands the right side panel
  // even when it is currently collapsed (unmounted inside SidebarSlide).
  const openWorkPanel = useOpenWorkPanel();
  useEffect(() => {
    if (!scope) return;
    const unregister = registerSideChatPanelActivator(() => {
      openWorkPanel('subagents');
    });
    return () => {
      unregister?.();
    };
  }, [openWorkPanel, scope]);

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
            {/* Chat is always the central protagonist so the agent can control
                whatever runs in the right side panel (Lines, Tasks, Files, Diff,
                Terminal, Browser). Its conversation index is portaled into the
                right panel's `conversations` section. */}
            <ChatPage projectScope={scope} hideContextNav embeddedInWorkShell category="all" openInLocalDraft conversationListPlacement="external" />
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
        <UniversalSelectionCommentLayer parentConversationId={searchParams.get('conversation')} />
      </WorkConversationIndexHostProvider>
    </WorkspaceShell>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
