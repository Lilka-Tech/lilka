import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ActiveProjectProvider, useActiveProject } from './contexts/ActiveProjectContext';
import { RecordingSetupModal } from './components/RecordingSetupModal';
import { ProjectWorkspaceChrome } from './ProjectWorkspaceChrome';
import { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';
import { writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';
import { ProjectChatPage } from './views/ProjectChatPage';
import { ProjectCodePage } from './views/ProjectCodePage';
import { ProjectCoworkPage } from './views/ProjectCoworkPage';
import { ProjectSettingsPage } from './views/ProjectSettingsPage';
import { ProjectHarnessPage } from './views/ProjectHarnessPage';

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
  position: 'relative',
};

const surfaceVisibleStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' };
const surfaceHiddenStyle: CSSProperties = { ...surfaceVisibleStyle, display: 'none' };

const PERSISTENT_TABS = new Set<ProjectWorkspaceTab>(['chat', 'code', 'cowork']);

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  if (segment === 'chat' || segment === 'code' || segment === 'cowork' || segment === 'settings' || segment === 'harness') return segment;
  // Legacy routes map to harness
  if (segment === 'memories' || segment === 'providers' || segment === 'recordings') return 'harness';
  return 'chat';
}

/**
 * Renders Chat, Code, and Cowork as persistent surfaces (mount once, then toggle visibility).
 * This preserves state (scroll position, typed input, terminal sessions, etc.) when switching tabs.
 */
function PersistentProjectSurfaces({ activeTab }: { activeTab: ProjectWorkspaceTab }) {
  const [visitedChat, setVisitedChat] = useState(activeTab === 'chat');
  const [visitedCode, setVisitedCode] = useState(activeTab === 'code');
  const [visitedCowork, setVisitedCowork] = useState(activeTab === 'cowork');

  const chatRef = useRef<HTMLDivElement | null>(null);
  const codeRef = useRef<HTMLDivElement | null>(null);
  const coworkRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeTab === 'chat') setVisitedChat(true);
    if (activeTab === 'code') setVisitedCode(true);
    if (activeTab === 'cowork') setVisitedCowork(true);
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

  useEffect(() => {
    if (activeTab === 'cowork') return;
    const el = document.activeElement;
    if (el instanceof HTMLElement && coworkRef.current?.contains(el)) el.blur();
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
      {visitedCowork && (
        <div ref={coworkRef} style={activeTab === 'cowork' ? surfaceVisibleStyle : surfaceHiddenStyle}>
          <ProjectCoworkPage />
        </div>
      )}
    </>
  );
}

/** Routes for non-persistent tabs (mount/unmount on navigation). */
function TransientRoutes() {
  return (
    <Routes>
      <Route path="settings" element={<ProjectSettingsPage />} />
      <Route path="harness" element={<ProjectHarnessPage />} />
      <Route path="memories" element={<Navigate to="../harness" replace />} />
      <Route path="recordings" element={<Navigate to="../harness" replace />} />
      <Route path="providers/*" element={<Navigate to="../harness" replace />} />
      <Route path="browser" element={<Navigate to="../harness" replace />} />
    </Routes>
  );
}

function ProjectWorkspaceShell() {
  const location = useLocation();
  const { projectId, project, scope, isLoading, isError, error } = useActiveProject();
  const activeTab = activeTabFromPath(location.pathname);
  const isPersistentTab = PERSISTENT_TABS.has(activeTab);
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);

  // Listen for global recording modal event from titlebar/dock
  useEffect(() => {
    const handler = () => setRecordingModalOpen(true);
    window.addEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
    return () => window.removeEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
  }, []);

  // Persist last visited tab
  useEffect(() => {
    writeProjectLastTab(projectId, activeTab);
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
      <ProjectWorkspaceChrome projectId={projectId} projectName={project.name} activeTab={activeTab} />
      <div style={bodyStyle}>
        {/* Persistent surfaces for Chat/Code/Cowork */}
        <PersistentProjectSurfaces activeTab={activeTab} />
        {/* Transient routes for other tabs (only render when a non-persistent tab is active) */}
        {!isPersistentTab && <TransientRoutes />}
      </div>
      {recordingModalOpen && (
        <RecordingSetupModal projectId={projectId} onClose={() => setRecordingModalOpen(false)} />
      )}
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
