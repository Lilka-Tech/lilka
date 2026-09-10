import type { CSSProperties } from 'react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { FeatureErrorBoundary } from '@/client/lilka/components/molecules/FeatureErrorBoundary';
import { APP_MODES, type AppMode, AppModeProvider, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { LoginPage } from '@/client/lilka/features/account/LoginPage';
import { BackgroundProvider } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { ChatShellProvider } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { InboxModal } from '@/client/lilka/features/inbox/InboxModal';
import { InboxPage } from '@/client/lilka/features/inbox/InboxPage';
import { INBOX_NOTIFICATIONS_QUERY } from '@/client/lilka/features/inbox/inboxQuery';
import { RecordingNavigationGuard } from '@/client/lilka/features/projects/components/RecordingNavigationGuard';
import { RecordingSetupModal } from '@/client/lilka/features/projects/components/RecordingSetupModal';
import { GlobalRecordingProvider } from '@/client/lilka/features/projects/contexts/GlobalRecordingProvider';
import { t as uiText } from '@/client/lilka/i18n';
import { AppModeRail, appModeFromPathSegment } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import { AutoUpdateNotice } from '@/client/lilka/layouts/AutoUpdateNotice/AutoUpdateNotice';
import { OPEN_INBOX_MODAL_EVENT, OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';
import { trpc } from '@/client/lilka/service';

const ConsolePage = lazy(() => import('@/client/lilka/features/console/ConsolePage.js').then((m) => ({ default: m.ConsolePage })));
const SettingsPage = lazy(() => import('@/client/lilka/features/settings/SettingsPage.js').then((m) => ({ default: m.SettingsPage })));
const SharedConversationPage = lazy(() =>
  import('@/client/lilka/features/chat/SharedConversationPage.js').then((m) => ({ default: m.SharedConversationPage })),
);
const ProjectsPage = lazy(() => import('@/client/lilka/features/projects/ProjectsPage.js').then((m) => ({ default: m.ProjectsPage })));
const ProjectWorkspaceLayout = lazy(() =>
  import('@/client/lilka/features/projects/ProjectWorkspaceLayout.js').then((m) => ({ default: m.ProjectWorkspaceLayout })),
);
const LogsPage = lazy(() => import('@/client/lilka/features/logs/LogsPage.js').then((m) => ({ default: m.LogsPage })));
const MarketPage = lazy(() => import('@/client/lilka/features/console/views/MarketView/index.js').then((m) => ({ default: m.MarketView })));
const ConnectorsPage = lazy(() => import('@/client/lilka/features/connectors/ConnectorsPage.js').then((m) => ({ default: m.ConnectorsPage })));
const CloudPage = lazy(() => import('@/client/lilka/features/cloud/CloudPage.js').then((m) => ({ default: m.CloudPage })));
// LoginPage é um formulário puro e pequeno (sem fetch); importar estático evita o
// atraso do chunk lazy + Suspense fallback ("Abrindo login") no primeiro acesso.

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

function RouteFallback({ title, message = uiText('components.preparing.the.requested.page.9baf31') }: { title: string; message?: string }) {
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
        <BackgroundProvider>
          <WorkspaceChromeProvider>
            <AppModeProvider>
              <ChatShellProvider>
                <GlobalRecordingProvider>
                  <AppShellRoutes />
                </GlobalRecordingProvider>
              </ChatShellProvider>
            </AppModeProvider>
          </WorkspaceChromeProvider>
        </BackgroundProvider>
      </WorkspacePreferencesProvider>
    </ThemeProvider>
  );
}

function AppShellRoutes() {
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);
  const [inboxModalOpen, setInboxModalOpen] = useState(false);
  const utils = trpc.useUtils();

  useEffect(() => {
    void utils.notificationRouter.queryNotifications.prefetch(INBOX_NOTIFICATIONS_QUERY);
  }, [utils]);

  // Lilka runs as a single unified chrome (the titlebar). Mark the body so the
  // titlebar styles apply in every runtime (Electron and browser/tests alike).
  useEffect(() => {
    document.body.dataset.electron = 'true';
    return () => {
      delete document.body.dataset.electron;
    };
  }, []);

  // Listen for recording modal open event from anywhere (titlebar, dock, etc.)
  useEffect(() => {
    const handler = () => setRecordingModalOpen(true);
    window.addEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
    return () => window.removeEventListener(OPEN_RECORDING_MODAL_EVENT, handler);
  }, []);

  useEffect(() => {
    const handler = () => {
      void utils.notificationRouter.queryNotifications.prefetch(INBOX_NOTIFICATIONS_QUERY);
      setInboxModalOpen(true);
    };
    window.addEventListener(OPEN_INBOX_MODAL_EVENT, handler);
    return () => window.removeEventListener(OPEN_INBOX_MODAL_EVENT, handler);
  }, [utils]);

  return (
    <>
      <ModeRouteSync />
      <RecordingNavigationGuard />
      {recordingModalOpen ? <RecordingSetupModal onClose={() => setRecordingModalOpen(false)} /> : null}
      <InboxModal isOpen={inboxModalOpen} onClose={() => setInboxModalOpen(false)} />
      <div className="lk-shell" style={shellStyle}>
        <AutoUpdateNotice />
        <AppModeRail />
        <div style={routeContainerStyle}>
          <Routes>
            {/* Projects — the central hub */}
            <Route
              path="/projects"
              element={
                <FeatureErrorBoundary feature="Projects">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.projects.186996')} />}>
                    <ProjectsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/projects/:projectId/*"
              element={
                <FeatureErrorBoundary feature="Project Workspace">
                  <Suspense fallback={<RouteFallback title={uiText('layouts.opening.project.workspace.204e49')} />}>
                    <ProjectWorkspaceLayout />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />

            {/* Console */}
            <Route
              path="/console/:category/:section"
              element={
                <FeatureErrorBoundary feature="Console">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.console.50fbfb')} />}>
                    <ConsolePage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/console/*"
              element={
                <FeatureErrorBoundary feature="Console">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.console.50fbfb')} />}>
                    <ConsolePage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/settings/:section"
              element={
                <FeatureErrorBoundary feature={uiText('settings.personal.settings.50603a')}>
                  <Suspense fallback={<RouteFallback title={uiText('layouts.opening.personal.settings.d5826c')} />}>
                    <SettingsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route path="/settings" element={<Navigate to="/settings/account" replace />} />
            <Route
              path="/marketplace/*"
              element={
                <FeatureErrorBoundary feature="Marketplace">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.marketplace.3afd23')} />}>
                    <MarketPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/logs/*"
              element={
                <FeatureErrorBoundary feature="Logs">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.logs.f6b764')} />}>
                    <LogsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/inbox"
              element={
                <FeatureErrorBoundary feature="Inbox">
                  <InboxPage />
                </FeatureErrorBoundary>
              }
            />
            <Route path="/workshop/*" element={<Navigate to="/projects" replace />} />
            <Route
              path="/connectors/*"
              element={
                <FeatureErrorBoundary feature="Connectors">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.connectors.ae07cf')} />}>
                    <ConnectorsPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/cloud"
              element={
                <FeatureErrorBoundary feature="Lilka Cloud">
                  <Suspense fallback={<RouteFallback title={uiText('components.opening.lilka.cloud.62ac68')} />}>
                    <CloudPage />
                  </Suspense>
                </FeatureErrorBoundary>
              }
            />
            <Route
              path="/login"
              element={
                <FeatureErrorBoundary feature="Login">
                  <LoginPage />
                </FeatureErrorBoundary>
              }
            />

            {/* Shared conversation */}
            <Route
              path="/share/:token"
              element={
                <Suspense fallback={<RouteFallback title={uiText('layouts.opening.shared.conversation.2d419f')} />}>
                  <SharedConversationPage />
                </Suspense>
              }
            />

            {/* Legacy redirects — all work routes redirect to projects */}
            <Route path="/chat/*" element={<Navigate to="/projects" replace />} />
            <Route path="/code/*" element={<Navigate to="/projects" replace />} />
            <Route path="/cowork/*" element={<Navigate to="/projects" replace />} />
            <Route path="/agents/*" element={<Navigate to="/projects" replace />} />
            <Route path="/agencies/*" element={<Navigate to="/projects" replace />} />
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
