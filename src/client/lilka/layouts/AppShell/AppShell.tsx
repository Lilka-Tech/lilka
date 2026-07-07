import type { CSSProperties } from 'react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { FeatureErrorBoundary } from '@/client/lilka/components/molecules/FeatureErrorBoundary';
import { APP_MODES, type AppMode, AppModeProvider, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ChatShellProvider } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { ActiveRecordingsMenu } from '@/client/lilka/features/projects/components/ActiveRecordingsMenu';
import { RecordingSetupModal } from '@/client/lilka/features/projects/components/RecordingSetupModal';
import { GlobalRecordingProvider } from '@/client/lilka/features/projects/contexts/GlobalRecordingProvider';
import { RecordingNavigationGuard } from '@/client/lilka/features/projects/components/RecordingNavigationGuard';
import { AppModeRail, appModeFromPathSegment } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/client/lilka/layouts/ConsoleSidebar';
import { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';
import { isElectron } from '@/client/lilka/lib/electron';

const ConsolePage = lazy(() => import('@/client/lilka/features/console/ConsolePage.js').then((m) => ({ default: m.ConsolePage })));
const SharedConversationPage = lazy(() =>
  import('@/client/lilka/features/chat/SharedConversationPage.js').then((m) => ({ default: m.SharedConversationPage })),
);
const WorkshopPage = lazy(() => import('@/client/lilka/features/workshop/WorkshopPage.js').then((m) => ({ default: m.WorkshopPage })));
const ProjectsPage = lazy(() => import('@/client/lilka/features/projects/ProjectsPage.js').then((m) => ({ default: m.ProjectsPage })));
const ProjectWorkspaceLayout = lazy(() =>
  import('@/client/lilka/features/projects/ProjectWorkspaceLayout.js').then((m) => ({ default: m.ProjectWorkspaceLayout })),
);
const LogsPage = lazy(() => import('@/client/lilka/features/logs/LogsPage.js').then((m) => ({ default: m.LogsPage })));
const InboxPage = lazy(() => import('@/client/lilka/features/inbox/InboxPage.js').then((m) => ({ default: m.InboxPage })));
const MarketPage = lazy(() => import('@/client/lilka/features/console/views/MarketView/index.js').then((m) => ({ default: m.MarketView })));
const ConnectorsPage = lazy(() => import('@/client/lilka/features/connectors/ConnectorsPage.js').then((m) => ({ default: m.ConnectorsPage })));
const LoginPage = lazy(() => import('@/client/lilka/features/account/LoginPage.js').then((m) => ({ default: m.LoginPage })));

const isAppMode = (value: string): value is AppMode => (APP_MODES as readonly string[]).includes(value);

function pathnameMode(pathname: string): string | undefined {
  return pathname.split('/').filter(Boolean)[0];
}

const shellStyle: CSSProperties = { flexDirection: 'column', position: 'relative' };
const routeContainerStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  boxSizing: 'border-box',
};

const fallbackStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 32,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};

function RouteFallback({ title, message = 'Preparando a tela solicitada.' }: { title: string; message?: string }) {
  return (
    <div style={fallbackStyle} aria-live="polite" aria-busy="true">
      <div style={{ width: 'min(420px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ color: 'var(--lk-fg)', fontSize: 13, fontWeight: 600 }}>{title}</div>
        <div>{message}</div>
        <div style={{ height: 8, borderRadius: 999, background: 'var(--lk-border)', opacity: 0.65, width: '100%' }} />
        <div style={{ height: 8, borderRadius: 999, background: 'var(--lk-border)', opacity: 0.65, width: '72%' }} />
      </div>
    </div>
  );
}

function ModeRouteSync() {
  const location = useLocation();
  const { mode, setMode } = useAppMode();

  useEffect(() => {
    const candidate = appModeFromPathSegment(pathnameMode(location.pathname));
    if (!candidate || !isAppMode(candidate)) return;
    if (candidate !== mode) setMode(candidate);
  }, [location.pathname, mode, setMode]);

  return null;
}

export function AppShell() {
  return (
    <ThemeProvider>
      <WorkspacePreferencesProvider>
        <WorkspaceChromeProvider>
          <AppModeProvider>
            <ChatShellProvider>
              <GlobalRecordingProvider>
                <AppShellRoutes />
              </GlobalRecordingProvider>
            </ChatShellProvider>
          </AppModeProvider>
        </WorkspaceChromeProvider>
      </WorkspacePreferencesProvider>
    </ThemeProvider>
  );
}

function AppShellRoutes() {
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);

  useEffect(() => {
    if (!isElectron()) return;
    document.body.dataset.electron = 'true';
    return () => {
      delete document.body.dataset.electron;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Listen for recording modal open event from anywhere (titlebar, dock, etc.)
  useEffect(() => {
    const handler = () => setRecordingModalOpen(true);
    window.addEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
    return () => window.removeEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
  }, []);

  return (
    <>
      <ModeRouteSync />
      <RecordingNavigationGuard />
      {!isElectron() ? <ActiveRecordingsMenu variant="floating" /> : null}
      {recordingModalOpen ? <RecordingSetupModal onClose={() => setRecordingModalOpen(false)} /> : null}
      <div className="lk-shell" style={shellStyle}>
        <AppModeRail />
        <div style={routeContainerStyle}>
          <Routes>
            {/* Projects — the central hub */}
            <Route
              path="/projects"
              element={
                <FeatureErrorBoundary feature="Projects">
                  <Suspense fallback={<RouteFallback title="Abrindo Projects" />}>
                    <ProjectsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/projects/:projectId/*"
              element={
                <FeatureErrorBoundary feature="Project Workspace">
                  <Suspense fallback={<RouteFallback title="Abrindo workspace do projeto" />}>
                    <ProjectWorkspaceLayout />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />

            {/* Console */}
            <Route
              path="/console/*"
              element={
                <FeatureErrorBoundary feature="Console">
                  <Suspense fallback={<RouteFallback title="Abrindo Console" />}>
                    <ConsolePage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/marketplace/*"
              element={
                <FeatureErrorBoundary feature="Marketplace">
                  <Suspense fallback={<RouteFallback title="Abrindo Marketplace" />}>
                    <MarketPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/logs/*"
              element={
                <FeatureErrorBoundary feature="Logs">
                  <Suspense fallback={<RouteFallback title="Abrindo Logs" />}>
                    <LogsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/inbox"
              element={
                <FeatureErrorBoundary feature="Inbox">
                  <Suspense fallback={<RouteFallback title="Abrindo Inbox" />}>
                    <InboxPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/workshop/*"
              element={
                <FeatureErrorBoundary feature="Workshop">
                  <Suspense fallback={<RouteFallback title="Abrindo Workshop" />}>
                    <WorkshopPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/connectors/*"
              element={
                <FeatureErrorBoundary feature="Connectors">
                  <Suspense fallback={<RouteFallback title="Abrindo Conectores" />}>
                    <ConnectorsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/login"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo login" />}>
                  <LoginPage />
                </Suspense>
              }
            />

            {/* Shared conversation */}
            <Route
              path="/share/:token"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo conversa compartilhada" />}>
                  <SharedConversationPage />
                </Suspense>
              }
            />

            {/* Legacy redirects — all work routes redirect to projects */}
            <Route path="/chat/*" element={<Navigate to="/projects" replace />} />
            <Route path="/code/*" element={<Navigate to="/projects" replace />} />
            <Route path="/cowork/*" element={<Navigate to="/projects" replace />} />
            <Route path="/agents/*" element={<Navigate to="/workshop/agents" replace />} />
            <Route path="/agencies/*" element={<Navigate to="/workshop/agencies" replace />} />
            <Route path="/agent-stack/*" element={<Navigate to="/console" replace />} />
            <Route path="/vault/*" element={<Navigate to="/console" replace />} />
            <Route path="/market/*" element={<Navigate to="/marketplace" replace />} />
            <Route path="/studio/*" element={<Navigate to="/projects" replace />} />
            <Route path="/scout/*" element={<Navigate to="/projects" replace />} />
            <Route path="/forge/*" element={<Navigate to="/projects" replace />} />
            <Route path="/foundation" element={<Navigate to="/console" replace />} />
            <Route path="/molecules" element={<Navigate to="/console" replace />} />
            <Route path="/prompts/*" element={<Navigate to="/console" replace />} />
            <Route path="/browser/*" element={<Navigate to="/console" replace />} />
            <Route path="/" element={<Navigate to="/projects" replace />} />
            <Route path="*" element={<Navigate to="/projects" replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}
