import { Activity, type CSSProperties, lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { clearLastActiveProjectId, writeLastActiveProjectId, writeProjectLastLocation, writeProjectLastTab } from '@/client/lilka/lib/projectWorkspaceStorage';
import { routeChunkLoaders } from '@/client/lilka/lib/routePrefetch';
import { normalizeProjectWorkspaceTab, projectWorkspacePath } from '@/client/lilka/lib/routes';
import { trpc } from '@/client/lilka/service';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { ActiveProjectWorkProvider } from './contexts/ActiveProjectWorkContext';
import { WorkspaceSurfaceActivityProvider } from './contexts/WorkspaceSurfaceActivityContext';
import type { ProjectWorkspaceTab } from './types';
import { useWorkspaceNavigationPerformance } from './workspaceNavigationPerformance';

// Shared with lib/routePrefetch so hover/idle prefetch and these lazy loads
// resolve the same module request (bundler dedupes → prefetch warms the cache).
const ProjectWorkPage = lazy(routeChunkLoaders.projectWork);
const HarnessLayout = lazy(routeChunkLoaders.harness);

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  backgroundColor: 'transparent',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  position: 'relative',
};

const surfaceVisibleStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' };
const surfaceFallbackStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };

function ProjectSurfaceFallback({ children }: { children: string }) {
  return (
    <div style={surfaceFallbackStyle} role="status">
      <InlineStatus icon="Refresh">{children}</InlineStatus>
    </div>
  );
}

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  return normalizeProjectWorkspaceTab(segment);
}

function PersistentWorkSurface({ active }: { active: boolean }) {
  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
      <div style={surfaceVisibleStyle}>
        <WorkspaceSurfaceActivityProvider active={active}>
          <Suspense fallback={<ProjectSurfaceFallback>{uiText('projects.opening.project.work.cf42c4')}</ProjectSurfaceFallback>}>
            <ProjectWorkPage />
          </Suspense>
        </WorkspaceSurfaceActivityProvider>
      </div>
    </Activity>
  );
}

function TransientRoutes() {
  return (
    <Routes>
      <Route path="broker" element={<Navigate to="../work" replace />} />
      <Route path="code" element={<Navigate to="../work" replace />} />
      <Route path="cowork" element={<Navigate to="../work" replace />} />
      <Route path="chat" element={<Navigate to="../work" replace />} />
      <Route path="agencies" element={<Navigate to="../work?view=agencies" replace />} />
      <Route path="settings" element={<Navigate to="../harness/resources/general" replace />} />
      <Route
        path="harness/*"
        element={
          <Suspense fallback={<ProjectSurfaceFallback>{uiText('projects.opening.project.harness.e6f0ca')}</ProjectSurfaceFallback>}>
            <HarnessLayout />
          </Suspense>
        }
      />
      <Route path="workshop/*" element={<Navigate to="../harness/resources/agents" replace />} />
      <Route path="memories" element={<Navigate to="../harness/resources/memories" replace />} />
      <Route path="recordings" element={<Navigate to="../harness/resources/recordings" replace />} />
      <Route path="providers/*" element={<Navigate to="../harness/resources/general" replace />} />
      <Route path="browser" element={<Navigate to="../harness/resources/browser" replace />} />
    </Routes>
  );
}

function ProjectWorkspaceBodyFlag() {
  useEffect(() => {
    document.body.dataset.projectWorkspace = 'true';
    return () => {
      delete document.body.dataset.projectWorkspace;
    };
  }, []);
  return null;
}

function ProjectWorkspaceShell() {
  const location = useLocation();
  const { projectId, project, scope, isProjectLoading, isError, error } = useActiveProject();
  const activeTab = activeTabFromPath(location.pathname);
  useWorkspaceNavigationPerformance(activeTab);
  const isWorkTab = activeTab === 'work';

  const utils = trpc.useUtils();

  useEffect(() => {
    if (!project) {
      if (!isProjectLoading && !isError && projectId) clearLastActiveProjectId(projectId);
      return;
    }
    writeProjectLastTab(projectId, activeTab);
    writeProjectLastLocation(projectId, location.pathname, location.search);
    writeLastActiveProjectId(projectId);
  }, [activeTab, isError, isProjectLoading, location.pathname, location.search, project, projectId]);

  useEffect(() => {
    if (!projectId) return;
    void utils.conversationRouter.queryConversations.prefetch({ projectId });
  }, [projectId, utils]);

  // Publish the active tab so chrome CSS can scope the full-height sidebars and
  // transparent titlebar treatment to the Work surface only (the Harness keeps
  // its own layout and titlebar chrome).
  useEffect(() => {
    document.body.dataset.workspaceTab = activeTab;
    return () => {
      delete document.body.dataset.workspaceTab;
    };
  }, [activeTab]);

  // Block only on the essential project data (project + sync state). Linked
  // agents/agencies load without gating the whole surface, so the workspace
  // paints as soon as the project resolves and entity-derived UI (counts, agent
  // pickers) fills in progressively. This breaks the previous serial waterfall
  // that kept a full-screen spinner up until every dependent query returned.
  if (isProjectLoading) {
    return (
      <div style={{ ...shellStyle, alignItems: 'center', justifyContent: 'center' }}>
        <InlineStatus icon="Refresh">{uiText('projects.loading.project.and.shared.harness.f4d531')}</InlineStatus>
      </div>
    );
  }

  if (isError) {
    return (
      <div style={shellStyle}>
        <EmptyState
          icon="Flag"
          title={uiText('projects.could.not.load.the.project.7ba134')}
          description={error?.message ?? uiText('components.try.again.shortly.1bb9de')}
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
        <EmptyState
          icon="FolderOpen"
          title={uiText('projects.project.not.found.ddd5d2')}
          description={uiText('projects.return.to.the.list.and.select.another.project.d4a898')}
          density="fill"
          role="note"
        />
      </div>
    );
  }

  return (
    <ActiveProjectWorkProvider activeSurface={isWorkTab ? 'work' : null}>
      <div style={shellStyle}>
        <div style={bodyStyle}>
          <Routes>
            <Route index element={<Navigate to={projectWorkspacePath(projectId, 'work')} replace />} />
            <Route path="work" element={<PersistentWorkSurface active />} />
            <Route path="*" element={<TransientRoutes />} />
          </Routes>
        </div>
      </div>
    </ActiveProjectWorkProvider>
  );
}

export function ProjectWorkspaceLayout() {
  return (
    <ActiveProjectProvider>
      <ProjectWorkspaceBodyFlag />
      <Routes>
        <Route path="*" element={<ProjectWorkspaceShell />} />
      </Routes>
    </ActiveProjectProvider>
  );
}
