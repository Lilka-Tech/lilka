import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useCompactConversationPanels } from '../hooks/useCompactConversationPanels';
import { useWorkCtrlTShortcut } from '../hooks/useWorkCtrlTShortcut';
import { ProjectAgenciesPage } from './ProjectAgenciesPage';
import { ResizableWorkSidePanel } from './ResizableWorkSidePanel';
import { WorkspaceChangesView } from './WorkspaceChangesView';
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel';

export type WorkSection = 'conversations' | 'agencies' | 'archived';

const WORK_SECTIONS: ContextNavItem[] = [
  { id: 'conversations', label: 'Conversas', icon: 'Chat' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
];

const WORK_FOOTER_SECTIONS: ContextNavItem[] = [{ id: 'archived', label: 'Arquivados', icon: 'Archive' }];
const CHANGES_PANEL_WIDTH_KEY = 'lilka:work:changesPanelWidth';
const FILES_PANEL_WIDTH_KEY = 'lilka:work:filesPanelWidth';

function ResizableChangesPanel({ projectId, showChangesOption }: { projectId: string; showChangesOption: boolean }) {
  return (
    <ResizableWorkSidePanel resizeAriaLabel="Redimensionar painel de alterações" storageKey={CHANGES_PANEL_WIDTH_KEY}>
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
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarHidden, setCodeSidebarTab, workConversationFocus, setWorkConversationFocus } = useWorkspaceChrome();
  const activeSection = workSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';
  const hasGitRepositories = (scope?.project.gitRepositories.length ?? 0) > 0;
  const isHomeProject = scope?.project.workspaceKind === 'home';
  const conversationSurface = activeSection !== 'agencies' && !(activeSection === 'archived' && archiveType === 'tasks');
  const compactPanels = useCompactConversationPanels();
  const focus = conversationSurface && (compactPanels.compact ? !compactPanels.panelsVisible : workConversationFocus);
  const showGitReviewPanel = hasGitRepositories;
  const showHomeFilesPanel = isHomeProject && Boolean(scope?.project.localFolderPath);
  const changesVisible = showGitReviewPanel && !codeSidebarHidden && (!isHomeProject || codeSidebarTab === 'changes');
  const filesVisible = showHomeFilesPanel && !codeSidebarHidden && codeSidebarTab === 'files';

  useEffect(() => {
    if (!scope || isHomeProject || !hasGitRepositories) return;
    if (codeSidebarTab === 'files') setCodeSidebarTab('changes');
  }, [codeSidebarTab, hasGitRepositories, isHomeProject, scope, setCodeSidebarTab]);

  useEffect(() => {
    if (!scope) return;
    if (!hasGitRepositories && !isHomeProject) setCodeSidebarHidden(true);
  }, [hasGitRepositories, isHomeProject, scope, setCodeSidebarHidden]);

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
      data-conversation-focus={focus}
      data-side-panel={changesVisible || filesVisible}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <div className="lk-work-layout__navigation">
        <ContextNav items={sectionItems} footerItems={WORK_FOOTER_SECTIONS} activeId={activeSection} onSelect={handleSectionChange} ariaLabel="Áreas do Work" />
      </div>
      <div className="lk-work-layout__workspace" style={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {conversationSurface && (
          <div className="lk-work-layout__focus-bar">
            <button
              type="button"
              aria-pressed={focus}
              onClick={() => (compactPanels.compact ? compactPanels.togglePanels() : setWorkConversationFocus(!focus))}
              title="Recolhe os painéis secundários. Ao sair, restaura o layout anterior."
            >
              {focus ? (compactPanels.compact ? 'Mostrar painéis' : 'Sair do foco') : 'Foco na conversa'}
            </button>
          </div>
        )}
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
      {changesVisible ? <ResizableChangesPanel projectId={scope.projectId} showChangesOption={!isHomeProject} /> : null}
      {filesVisible && scope.project.localFolderPath ? (
        <ResizableWorkSidePanel resizeAriaLabel="Redimensionar painel de arquivos" storageKey={FILES_PANEL_WIDTH_KEY}>
          <WorkspaceFilesPanel projectId={scope.projectId} localFolderPath={scope.project.localFolderPath} />
        </ResizableWorkSidePanel>
      ) : null}
    </div>
  );
}

/** @deprecated Use ProjectWorkPage */
export const ProjectBrokerPage = ProjectWorkPage;
