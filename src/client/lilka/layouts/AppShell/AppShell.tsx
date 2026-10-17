import type { CSSProperties } from 'react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { FeatureErrorBoundary } from '@/client/lilka/components/molecules/FeatureErrorBoundary';
import { APP_MODES, type AppMode, AppModeProvider, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { LoginPage } from '@/client/lilka/features/account/LoginPage';
import { BackgroundProvider } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { ChatShellProvider } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { isConsoleSectionId } from '@/client/lilka/features/console/console-navigation';
import { InboxModal } from '@/client/lilka/features/inbox/InboxModal';
import { InboxPage } from '@/client/lilka/features/inbox/InboxPage';
import { INBOX_NOTIFICATIONS_QUERY } from '@/client/lilka/features/inbox/inboxQuery';
import { RecordingNavigationGuard } from '@/client/lilka/features/projects/components/RecordingNavigationGuard';
import { RecordingSetupModal } from '@/client/lilka/features/projects/components/RecordingSetupModal';
import { GlobalRecordingProvider } from '@/client/lilka/features/projects/contexts/GlobalRecordingProvider';
import { isPersonalSettingsSection, personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { AppModeRail, appModeFromPathSegment } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import { AutoUpdateNotice } from '@/client/lilka/layouts/AutoUpdateNotice/AutoUpdateNotice';
import { OPEN_INBOX_MODAL_EVENT, OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';
import { prefetchRouteChunksIdle, type RouteChunkKey, routeChunkLoaders } from '@/client/lilka/lib/routePrefetch';
import { trpc } from '@/client/lilka/service';
import { AppStartupRedirect } from '@/client/lilka/layouts/AppShell/AppStartupRedirect';

// Lazy factories are shared with the prefetch utility so an eager prefetch
// (on hover/focus/idle) and the routed `lazy()` resolve the exact same module
// request — the bundler dedupes them, so prefetch warms the cache and the
// routed load becomes instant. See lib/routePrefetch.ts.
const SharedConversationPage = lazy(routeChunkLoaders.sharedConversation);
const ProjectsPage = lazy(routeChunkLoaders.projects);
const ProjectWorkspaceLayout = lazy(routeChunkLoaders.projectWorkspace);
const LogsPage = lazy(routeChunkLoaders.logs);
const MarketPage = lazy(routeChunkLoaders.marketplace);
const ConnectorsPage = lazy(routeChunkLoaders.connectors);
// LoginPage é um formulário puro e pequeno (sem fetch); importar estático evita o
// atraso do chunk lazy + Suspense fallback ("Abrindo login") no primeiro acesso.

const isAppMode = (value: string): value is AppMode => (APP_MODES as readonly string[]).includes(value);

function pathnameMode(pathname: string): string | undefined {
  return pathname.split('/').filter(Boolean)[0];
}

const shellStyle: CSSProperties = {
  flexDirection: 'column',
  position: 'relative',
};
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
      <div
        style={{
          width: 'min(420px, 100%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ color: 'var(--lk-fg)', fontSize: 13, fontWeight: 600 }}>{title}</div>
        <div>{message}</div>
        <div
          style={{
            height: 8,
            borderRadius: 999,
            background: 'var(--lk-border)',
            opacity: 0.65,
            width: '100%',
          }}
        />
        <div
          style={{
            height: 8,
            borderRadius: 999,
            background: 'var(--lk-border)',
            opacity: 0.65,
            width: '72%',
          }}
        />
      </div>
    </div>
  );
}

function resolveActiveMode(pathname: string, search: string): AppMode | null {
  const segment = pathnameMode(pathname);
  if (segment === 'projects') {
    const view = new URLSearchParams(search).get('view');
    if (view === 'settings') return 'settings';
    if (view === 'notifications') return 'inbox';
    if (view === 'marketplace') return 'marketplace';
    if (view === 'console') return 'console';
    return 'projects';
  }
  const candidate = appModeFromPathSegment(segment);
  return candidate && isAppMode(candidate) ? candidate : null;
}

function LegacySettingsRedirect() {
  const { section } = useParams<{ section?: string }>();
  const target = isPersonalSettingsSection(section) ? personalSettingsPath(section) : personalSettingsPath('account');
  return <Navigate to={target} replace />;
}

function LegacyConsoleRedirect() {
  const { section } = useParams<{ section?: string }>();
  const target = isConsoleSectionId(section) ? projectsHubPath('console', section) : projectsHubPath('console');
  return <Navigate to={target} replace />;
}

function ModeRouteSync() {
  const location = useLocation();
  useEffect(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    const query = new URLSearchParams(location.search);
    const section = query.get('section') ?? query.get('view') ?? segments.at(-1) ?? 'Projetos';
    const titles: Record<string, string> = {
      projects: uiText('components.projects.2ae76d'),
      work: uiText('projects.open.work.9312b8'),
      console: 'Console',
      voice: uiText('components.voice.0d1c9a'),
      marketplace: 'Marketplace',
      logs: 'Logs',
      agents: uiText('components.agents.9930c6'),
      agencies: uiText('components.agencies.24a882'),
      identity: uiText('components.identity.75d067'),
      implementation: uiText('workshop.implementation.09af8e'),
      commands: uiText('components.commands.0c3e00'),
      tasks: uiText('projects.tasks.and.runs.1c0514'),
      usage: uiText('components.usage.and.costs.5fc88f'),
      settings: uiText('chat.settings.cfe85a'),
      account: uiText('components.account.4d0751'),
    };
    document.title = `${titles[section] ?? section.replaceAll('-', ' ')} · Lilka`;
  }, [location.pathname, location.search]);
  const { mode, setMode } = useAppMode();

  useEffect(() => {
    const candidate = resolveActiveMode(location.pathname, location.search);
    if (!candidate) return;
    if (candidate !== mode) setMode(candidate);
  }, [location.pathname, location.search, mode, setMode]);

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
  const location = useLocation();

  useEffect(() => {
    void utils.notificationRouter.queryNotifications.prefetch(INBOX_NOTIFICATIONS_QUERY);
  }, [utils]);

  // Warm up the chunks of the destinations the user is most likely to hit next,
  // during idle time, so navigation does not pay the download+parse cost on
  // click. The current top-level section informs the priority order.
  useEffect(() => {
    const segment = pathnameMode(location.pathname);
    const priority: RouteChunkKey[] =
      segment === 'projects'
        ? // On the projects list/workspace, the workspace surfaces dominate.
          ['projectWorkspace', 'projectWork', 'harness', 'console']
        : // Elsewhere, returning to projects is the most common next move.
          ['projects', 'projectWorkspace', 'console'];
    const handle = prefetchRouteChunksIdle(priority);
    return () => handle.cancel();
  }, [location.pathname]);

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
      <AppStartupRedirect />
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

            {/* Console now lives inside the projects hub (?view=console). Old routes redirect. */}
            <Route path="/console/:category/:section" element={<LegacyConsoleRedirect />} />
            <Route path="/console/*" element={<Navigate to={projectsHubPath('console')} replace />} />
            <Route path="/settings/:section" element={<LegacySettingsRedirect />} />
            <Route path="/settings" element={<Navigate to={personalSettingsPath('account')} replace />} />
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
            {/* Lilka Cloud console retired — managed from the harness Subscription settings section. */}
            <Route path="/cloud" element={<Navigate to="/projects" replace />} />
            <Route path="/cloud/*" element={<Navigate to="/projects" replace />} />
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
