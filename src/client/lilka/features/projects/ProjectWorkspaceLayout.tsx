import { Activity, type CSSProperties, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AppBottomBarContainer } from '@/client/lilka/layouts/AppBottomBar/AppBottomBarContainer';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { ActiveProjectWorkProvider } from './contexts/ActiveProjectWorkContext';
import { WorkspaceSurfaceActivityProvider } from './contexts/WorkspaceSurfaceActivityContext';
import { writeLastActiveProjectId, writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';
import { useWorkspaceNavigationPerformance } from './workspaceNavigationPerformance';

// A project workspace has several large, independent tools. Keep each one
// outside the shell's initial route graph so a cold visit never blocks the
// rest of the workspace while unrelated modules are transformed and loaded.
const ProjectBrokerPage = lazy(() => import('./views/ProjectBrokerPage.js').then((module) => ({ default: module.ProjectBrokerPage })));
const PersistentProjectCodeSurface = lazy(() => import('./views/ProjectCodePage.js').then((module) => ({ default: module.PersistentProjectCodeSurface })));
const HarnessLayout = lazy(() => import('./harness/HarnessLayout.js').then((module) => ({ default: module.HarnessLayout })));

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  backgroundColor: 'var(--lk-bg)',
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

const PERSISTENT_TABS = new Set<ProjectWorkspaceTab>(['broker', 'code']);

function ProjectSurfaceFallback({ children }: { children: string }) {
  return (
    <div style={surfaceFallbackStyle} role="status">
      <InlineStatus icon="Refresh">{children}</InlineStatus>
    </div>
  );
}

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  if (segment === 'broker' || segment === 'code' || segment === 'harness') return segment;
  if (segment === 'chat' || segment === 'agencies') return 'broker';
  if (segment === 'workshop') return 'harness';
  if (segment === 'cowork') return 'code';
  // Legacy routes map to harness
  if (segment === 'settings' || segment === 'memories' || segment === 'providers' || segment === 'recordings') return 'harness';
  return 'broker';
}

/**
 * Renders Broker and Cowork as persistent surfaces (mount once, then toggle visibility).
 * This preserves state (scroll position, typed input, terminal sessions, etc.) when switching tabs.
 */
function PersistentProjectSurfaces({ activeTab }: { activeTab: ProjectWorkspaceTab }) {
  const [visitedBroker, setVisitedBroker] = useState(activeTab === 'broker');
  const [visitedCode, setVisitedCode] = useState(activeTab === 'code');

  const chatRef = useRef<HTMLDivElement | null>(null);
  const codeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeTab === 'broker') setVisitedBroker(true);
    if (activeTab === 'code') setVisitedCode(true);
  }, [activeTab]);

  // Blur elements inside hidden surfaces to avoid capturing keyboard events
  useEffect(() => {
    if (activeTab === 'broker') return;
    const el = document.activeElement;
    if (el instanceof HTMLElement && chatRef.current?.contains(el)) el.blur();
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'code') return;
    const el = document.activeElement;
    if (el instanceof HTMLElement && codeRef.current?.contains(el)) el.blur();
  }, [activeTab]);

  return (
    <>
      {visitedBroker && (
        <Activity mode={activeTab === 'broker' ? 'visible' : 'hidden'}>
          <div ref={chatRef} style={surfaceVisibleStyle}>
            <WorkspaceSurfaceActivityProvider active={activeTab === 'broker'}>
              <Suspense fallback={<ProjectSurfaceFallback>Abrindo Broker do projeto.</ProjectSurfaceFallback>}>
                <ProjectBrokerPage />
              </Suspense>
            </WorkspaceSurfaceActivityProvider>
          </div>
        </Activity>
      )}
      {visitedCode && (
        <div ref={codeRef} style={{ ...surfaceVisibleStyle, display: activeTab === 'code' ? 'flex' : 'none' }}>
          <WorkspaceSurfaceActivityProvider active={activeTab === 'code'}>
            <Suspense fallback={<ProjectSurfaceFallback>Abrindo Cowork do projeto.</ProjectSurfaceFallback>}>
              <PersistentProjectCodeSurface active={activeTab === 'code'} />
            </Suspense>
          </WorkspaceSurfaceActivityProvider>
        </div>
      )}
    </>
  );
}

/** Routes for non-persistent tabs (mount/unmount on navigation). */
function TransientRoutes() {
  return (
    <Routes>
      <Route path="settings" element={<Navigate to="../harness/settings/general" replace />} />
      <Route
        path="harness/*"
        element={
          <Suspense fallback={<ProjectSurfaceFallback>Abrindo Harness do projeto.</ProjectSurfaceFallback>}>
            <HarnessLayout />
          </Suspense>
        }
      />
      <Route path="workshop/*" element={<Navigate to="../harness/workshop" replace />} />
      <Route path="memories" element={<Navigate to="../harness/resources/memories" replace />} />
      <Route path="recordings" element={<Navigate to="../harness/resources/recordings" replace />} />
      <Route path="providers/*" element={<Navigate to="../harness/settings/general" replace />} />
      <Route path="browser" element={<Navigate to="../harness/resources/browser" replace />} />
    </Routes>
  );
}

function ProjectWorkspaceChrome() {
  return <AppBottomBarContainer />;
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
  const { projectId, project, scope, isLoading, isError, error } = useActiveProject();
  const activeTab = activeTabFromPath(location.pathname);
  useWorkspaceNavigationPerformance(activeTab);
  const isPersistentTab = PERSISTENT_TABS.has(activeTab);

  // Persist last visited tab and active project for global navigation.
  useEffect(() => {
    writeProjectLastTab(projectId, activeTab);
    writeLastActiveProjectId(projectId);
  }, [projectId, activeTab]);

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
    <ActiveProjectWorkProvider activeSurface={activeTab === 'broker' ? 'broker' : activeTab === 'code' ? 'code' : null}>
      <div style={shellStyle}>
        <div style={bodyStyle}>
          {/* Persistent surfaces for Broker/Cowork */}
          <PersistentProjectSurfaces activeTab={activeTab} />
          {/* Transient routes (only rendered for a non-persistent tab). */}
          {!isPersistentTab && (
            <div key={activeTab} style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <TransientRoutes />
            </div>
          )}
        </div>
        <ProjectWorkspaceChrome />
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
