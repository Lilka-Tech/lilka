import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { HarnessLayout } from './harness/HarnessLayout';
import { writeLastActiveProjectId, writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';
import { ProjectAgenciesPage } from './views/ProjectAgenciesPage';
import { ProjectChatPage } from './views/ProjectChatPage';
import { ProjectCodePage } from './views/ProjectCodePage';
import { ProjectExecutionDebugPage } from './views/ProjectExecutionDebugPage';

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
const surfaceHiddenStyle: CSSProperties = { ...surfaceVisibleStyle, display: 'none' };

const PERSISTENT_TABS = new Set<ProjectWorkspaceTab>(['chat', 'code']);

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
      {visitedChat && (
        <div ref={chatRef} style={activeTab === 'chat' ? surfaceVisibleStyle : surfaceHiddenStyle}>
          <ProjectChatPage />
        </div>
      )}
      {visitedCode && (
        <div ref={codeRef} style={activeTab === 'code' ? surfaceVisibleStyle : surfaceHiddenStyle}>
          <ProjectCodePage />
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
      <Route path="agencies" element={<ProjectAgenciesPage />} />
      <Route path="harness/*" element={<HarnessLayout />} />
      <Route path="workshop/*" element={<Navigate to="../harness/workshop" replace />} />
      <Route path="memories" element={<Navigate to="../harness/resources/memories" replace />} />
      <Route path="recordings" element={<Navigate to="../harness/overview" replace />} />
      <Route path="providers/*" element={<Navigate to="../harness/settings/general" replace />} />
      <Route path="browser" element={<Navigate to="../harness/resources/browser" replace />} />
      <Route path="debug/runs/:traceId" element={<ProjectExecutionDebugPage />} />
    </Routes>
  );
}

function ProjectWorkspaceShell() {
  const location = useLocation();
  const { projectId, project, scope, isLoading, isError, error } = useActiveProject();
  const activeTab = activeTabFromPath(location.pathname);
  const isDebugRoute = location.pathname.split('/').filter(Boolean)[2] === 'debug';
  const isPersistentTab = !isDebugRoute && PERSISTENT_TABS.has(activeTab);

  // Persist last visited tab and active project for global navigation.
  useEffect(() => {
    if (!isDebugRoute) writeProjectLastTab(projectId, activeTab);
    writeLastActiveProjectId(projectId);
  }, [projectId, activeTab, isDebugRoute]);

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
