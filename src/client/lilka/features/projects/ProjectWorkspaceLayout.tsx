import { Activity, type CSSProperties, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { WorkspaceSurfaceActivityProvider } from './contexts/WorkspaceSurfaceActivityContext';
import { writeLastActiveProjectId, writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';
import { useWorkspaceNavigationPerformance } from './workspaceNavigationPerformance';

// A project workspace has several large, independent tools. Keep each one
// outside the shell's initial route graph so a cold visit never blocks the
// rest of the workspace while unrelated modules are transformed and loaded.
const ProjectChatPage = lazy(() => import('./views/ProjectChatPage.js').then((module) => ({ default: module.ProjectChatPage })));
const PersistentProjectCodeSurface = lazy(() => import('./views/ProjectCodePage.js').then((module) => ({ default: module.PersistentProjectCodeSurface })));
const ProjectAgenciesPage = lazy(() => import('./views/ProjectAgenciesPage.js').then((module) => ({ default: module.ProjectAgenciesPage })));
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

const PERSISTENT_TABS = new Set<ProjectWorkspaceTab>(['chat', 'code']);

function ProjectSurfaceFallback({ children }: { children: string }) {
  return (
    <div style={surfaceFallbackStyle} role="status">
      <InlineStatus icon="Refresh">{children}</InlineStatus>
    </div>
  );
}

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  if (segment === 'chat' || segment === 'code' || segment === 'agencies' || segment === 'harness') return segment;
  if (segment === 'workshop') return 'harness';
  if (segment === 'cowork') return 'code';
  // Legacy routes map to harness
  if (segment === 'settings' || segment === 'memories' || segment === 'providers' || segment === 'recordings') return 'harness';
  return 'chat';
}

/**
 * Renders Chat and Code as persistent surfaces (mount once, then toggle visibility).
 * This preserves state (scroll position, typed input, terminal sessions, etc.) when switching tabs.
 */
function PersistentProjectSurfaces({ activeTab }: { activeTab: ProjectWorkspaceTab }) {
  const { preferences } = useWorkspacePreferences();
  const lowMemoryMode = preferences.lowMemoryMode;
  const [visitedChat, setVisitedChat] = useState(activeTab === 'chat');
  const [visitedCode, setVisitedCode] = useState(activeTab === 'code');

  const chatRef = useRef<HTMLDivElement | null>(null);
  const codeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeTab === 'chat') setVisitedChat(true);
    if (activeTab === 'code') setVisitedCode(true);
  }, [activeTab]);

  // Blur elements inside hidden surfaces to avoid capturing keyboard events
  useEffect(() => {
    if (activeTab === 'chat') return;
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
      {visitedChat && (!lowMemoryMode || activeTab === 'chat') && (
        <Activity mode={activeTab === 'chat' ? 'visible' : 'hidden'}>
          <div ref={chatRef} style={surfaceVisibleStyle}>
            <WorkspaceSurfaceActivityProvider active={activeTab === 'chat'}>
              <Suspense fallback={<ProjectSurfaceFallback>Abrindo conversa do projeto.</ProjectSurfaceFallback>}>
                <ProjectChatPage />
              </Suspense>
            </WorkspaceSurfaceActivityProvider>
          </div>
        </Activity>
      )}
      {visitedCode && (
        <div ref={codeRef} style={{ ...surfaceVisibleStyle, display: activeTab === 'code' ? 'flex' : 'none' }}>
          <WorkspaceSurfaceActivityProvider active={activeTab === 'code'}>
            <Suspense fallback={<ProjectSurfaceFallback>Abrindo Cowork do projeto.</ProjectSurfaceFallback>}>
              <PersistentProjectCodeSurface active={activeTab === 'code'} suspendWhenHidden={lowMemoryMode} />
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
        path="agencies"
        element={
          <Suspense fallback={<InlineStatus icon="Refresh">Abrindo agências do projeto.</InlineStatus>}>
            <ProjectAgenciesPage />
          </Suspense>
        }
      />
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
      <Route path="recordings" element={<Navigate to="../harness/overview" replace />} />
      <Route path="providers/*" element={<Navigate to="../harness/settings/general" replace />} />
      <Route path="browser" element={<Navigate to="../harness/resources/browser" replace />} />
    </Routes>
  );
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
    <div style={shellStyle}>
      <div style={bodyStyle}>
        {/* Persistent surfaces for Chat/Code */}
        <PersistentProjectSurfaces activeTab={activeTab} />
        {/* Transient routes for other tabs (only render when a non-persistent tab is active) */}
        {!isPersistentTab && (
          <div key={activeTab} style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <TransientRoutes />
          </div>
        )}
      </div>
    </div>
  );
}

export function ProjectWorkspaceLayout() {
  return (
    <ActiveProjectProvider>
      <Routes>
        <Route path="*" element={<ProjectWorkspaceShell />} />
      </Routes>
    </ActiveProjectProvider>
  );
}
