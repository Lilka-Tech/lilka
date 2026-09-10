import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { t as uiText } from '@/client/lilka/i18n';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { ProjectAgenciesPage } from './ProjectAgenciesPage';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkspaceChangesView } from './WorkspaceChangesView';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';

export type WorkSection = 'conversations' | 'agencies' | 'archived';

const WORK_SECTIONS: ContextNavItem[] = [
  { id: 'conversations', label: uiText('components.conversations.86d0e6'), icon: 'Chat' },
  { id: 'agencies', label: uiText('components.agencies.24a882'), icon: 'Agency' },
];

const WORK_FOOTER_SECTIONS: ContextNavItem[] = [{ id: 'archived', label: uiText('components.archived.40f199'), icon: 'Archive' }];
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
  const { codeSidebarHidden, setWorkConversationFocus } = useWorkspaceChrome();
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';
  const hasGitRepositories = (scope?.project.gitRepositories.length ?? 0) > 0;
  const isHomeProject = scope?.project.workspaceKind === 'home';
  const changesVisible = !codeSidebarHidden && !isHomeProject && hasGitRepositories;
  const filesVisible = !codeSidebarHidden && !changesVisible;

  // The removed focus mode must not keep legacy installs trapped with hidden panels.
  useEffect(() => setWorkConversationFocus(false), [setWorkConversationFocus]);

  const sectionItems = useMemo(
    () =>
      WORK_SECTIONS.map((item) => ({
        ...item,
        count: item.id === 'agencies' ? scope?.linkedAgencies.length : undefined,
      })),
    [scope?.linkedAgencies.length],
  );

  const handleSectionChange = useCallback(
    (id: string) => {
      const nextSection = id as WorkSection;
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
      <div className="lk-work-layout__navigation">
        <ContextNav
          items={sectionItems}
          footerItems={WORK_FOOTER_SECTIONS}
          activeId={activeSection}
          onSelect={handleSectionChange}
          ariaLabel={uiText('projects.work.areas.e91863')}
        />
      </div>
      <div
        className="lk-work-layout__workspace"
        style={{
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {activeSection === 'agencies' || (activeSection === 'archived' && archiveType === 'tasks') ? (
          <ProjectAgenciesPage
            hideContextNav
            archived={activeSection === 'archived'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        ) : (
          <ChatPage
            projectScope={scope}
            hideContextNav
            category={activeSection === 'archived' ? 'archived' : 'all'}
            openInLocalDraft={activeSection === 'conversations'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        )}
      </div>
      {changesVisible ? <ResizableChangesPanel key={scope.projectId} projectId={scope.projectId} showChangesOption={!isHomeProject} /> : null}
      {filesVisible ? (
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
    </div>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
