import type { CSSProperties } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BrowserPage } from '@/client/lilka/features/browser/BrowserPage';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { ProjectWorkspaceChrome } from './ProjectWorkspaceChrome';
import { readProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';
import { ProjectChatPage } from './views/ProjectChatPage';
import { ProjectCodePage } from './views/ProjectCodePage';
import { ProjectCoworkPage } from './views/ProjectCoworkPage';
import { ProjectHarnessView } from './views/ProjectHarnessView';
import { ProjectMemoriesView } from './views/ProjectMemoriesView';
import { ProjectProvidersView } from './views/ProjectProvidersView';
import { ProjectRecordingsView } from './views/ProjectRecordingsView';
import { ProjectSettingsView } from './views/ProjectSettingsView';

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  if (
    segment === 'chat' ||
    segment === 'code' ||
    segment === 'cowork' ||
    segment === 'harness' ||
    segment === 'browser' ||
    segment === 'memories' ||
    segment === 'providers' ||
    segment === 'recordings' ||
    segment === 'settings'
  )
    return segment;
  return 'chat';
}

function ProjectWorkspaceShell() {
  const location = useLocation();
  const { projectId, project, scope, isShared, isLoading, isError, error } = useActiveProject();
  const activeTab = activeTabFromPath(location.pathname);

  if (isLoading) {
    return (
      <div style={{ ...shellStyle, alignItems: 'center', justifyContent: 'center' }}>
        <InlineStatus icon="Refresh">Carregando projeto e harness compartilhado.</InlineStatus>
      </div>
    );
  }

  if (isError) {
    return (
      <div style={shellStyle}>
        <EmptyState
          icon="Flag"
          title="Não foi possível carregar o projeto"
          description={error?.message ?? 'Tente novamente em instantes.'}
          density="fill"
          tone="error"
          role="alert"
        />
      </div>
    );
  }

  if (!project || !scope) {
    return (
      <div style={shellStyle}>
        <EmptyState icon="FolderOpen" title="Projeto não encontrado" description="Volte para a lista e selecione outro projeto." density="fill" role="note" />
      </div>
    );
  }

  return (
    <div style={shellStyle}>
      <ProjectWorkspaceChrome
        projectId={projectId}
        projectName={project.name}
        projectEmoji={project.emoji}
        activeTab={activeTab}
        isShared={isShared}
        project={{
          id: projectId,
          name: project.name,
          emoji: project.emoji,
          description: project.description,
          localFolderPath: project.localFolderPath,
          recordingsTtlDays: project.recordingsTtlDays,
        }}
      />
      <div style={bodyStyle}>
        <Outlet context={scope} />
      </div>
    </div>
  );
}

function ProjectWorkspaceRedirect() {
  const { projectId } = useActiveProject();
  const tab = readProjectLastTab(projectId);
  return <Navigate to={tab} replace />;
}

function ProjectBrowserPage() {
  const { scope } = useActiveProject();
  return <BrowserPage projectScope={scope} />;
}

export function ProjectWorkspaceLayout() {
  return (
    <ActiveProjectProvider>
      <Routes>
        <Route element={<ProjectWorkspaceShell />}>
          <Route index element={<ProjectWorkspaceRedirect />} />
          <Route path="chat" element={<ProjectChatPage />} />
          <Route path="code" element={<ProjectCodePage />} />
          <Route path="cowork" element={<ProjectCoworkPage />} />
          <Route path="harness" element={<ProjectHarnessView />} />
          <Route path="browser" element={<ProjectBrowserPage />} />
          <Route path="memories" element={<ProjectMemoriesView />} />
          <Route path="providers/*" element={<ProjectProvidersView />} />
          <Route path="recordings" element={<ProjectRecordingsView />} />
          <Route path="settings" element={<ProjectSettingsView />} />
          <Route path="*" element={<ProjectWorkspaceRedirect />} />
        </Route>
      </Routes>
    </ActiveProjectProvider>
  );
}
