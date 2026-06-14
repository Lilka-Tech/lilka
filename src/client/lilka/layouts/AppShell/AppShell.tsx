import type { CSSProperties } from 'react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { APP_MODES, type AppMode, AppModeProvider, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ChatShellProvider } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { AppModeRail, appModeFromPathSegment } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/client/lilka/layouts/ConsoleSidebar';
import { MobileDrawerTrigger } from '@/client/lilka/layouts/MobileDrawerTrigger';
import { isElectron } from '@/client/lilka/lib/electron';

const VaultPage = lazy(() => import('@/client/lilka/features/vault/VaultPage.js').then((m) => ({ default: m.VaultPage })));
const ChatPage = lazy(() => import('@/client/lilka/features/chat/index.js').then((m) => ({ default: m.ChatPage })));
const SharedConversationPage = lazy(() =>
  import('@/client/lilka/features/chat/SharedConversationPage.js').then((m) => ({ default: m.SharedConversationPage })),
);
const CoworkPage = lazy(() => import('@/client/lilka/features/cowork/index.js').then((m) => ({ default: m.CoworkPage })));
const CodePage = lazy(() => import('@/client/lilka/features/code/index.js').then((m) => ({ default: m.CodePage })));
const MobilePage = lazy(() => import('@/client/lilka/features/mobile/index.js').then((m) => ({ default: m.MobilePage })));
const AgentsPage = lazy(() => import('@/client/lilka/features/agents/AgentsPage.js').then((m) => ({ default: m.AgentsPage })));
const AgenciesPage = lazy(() => import('@/client/lilka/features/agencies/AgenciesPage.js').then((m) => ({ default: m.AgenciesPage })));
const ProjectsPage = lazy(() => import('@/client/lilka/features/projects/ProjectsPage.js').then((m) => ({ default: m.ProjectsPage })));
const ProjectWorkspaceLayout = lazy(() =>
  import('@/client/lilka/features/projects/ProjectWorkspaceLayout.js').then((m) => ({ default: m.ProjectWorkspaceLayout })),
);
const LogsPage = lazy(() => import('@/client/lilka/features/logs/LogsPage.js').then((m) => ({ default: m.LogsPage })));
const MarketPage = lazy(() => import('@/client/lilka/features/console/views/MarketView/index.js').then((m) => ({ default: m.MarketView })));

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
const persistentSurfaceStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex' };
const hiddenPersistentSurfaceStyle: CSSProperties = { ...persistentSurfaceStyle, display: 'none' };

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
              <AppShellRoutes />
            </ChatShellProvider>
          </AppModeProvider>
        </WorkspaceChromeProvider>
      </WorkspacePreferencesProvider>
    </ThemeProvider>
  );
}

function AppShellRoutes() {
  const location = useLocation();
  const isCoworkRoute = appModeFromPathSegment(pathnameMode(location.pathname)) === 'cowork';
  const [hasVisitedCowork, setHasVisitedCowork] = useState(isCoworkRoute);
  const coworkSurfaceRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (isCoworkRoute) setHasVisitedCowork(true);
  }, [isCoworkRoute]);

  useEffect(() => {
    if (isCoworkRoute) return;
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement && coworkSurfaceRef.current?.contains(activeElement)) {
      activeElement.blur();
    }
  }, [isCoworkRoute]);

  return (
    <>
      <ModeRouteSync />
      <div className="lk-shell" style={shellStyle}>
        <AppModeRail />
        <div style={routeContainerStyle}>
          <Routes>
            {/* New primary routes */}
            <Route
              path="/chat/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Chat" />}>
                  <ChatPage />
                </Suspense>
              }
            />
            <Route
              path="/code/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Code" />}>
                  <CodePage />
                </Suspense>
              }
            />
            <Route
              path="/agent-stack/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Agent Stack" />}>
                  <VaultPage />
                </Suspense>
              }
            />
            <Route
              path="/marketplace/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Marketplace" />}>
                  <MarketPage />
                </Suspense>
              }
            />
            <Route
              path="/logs/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Logs" />}>
                  <LogsPage />
                </Suspense>
              }
            />
            <Route
              path="/agents/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Agents" />}>
                  <AgentsPage />
                </Suspense>
              }
            />
            <Route
              path="/agencies/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Agencies" />}>
                  <AgenciesPage />
                </Suspense>
              }
            />
            <Route
              path="/projects"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Projects" />}>
                  <ProjectsPage />
                </Suspense>
              }
            />
            <Route
              path="/projects/:projectId/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo workspace do projeto" />}>
                  <ProjectWorkspaceLayout />
                </Suspense>
              }
            />
            <Route path="/cowork/*" element={null} />

            {/* Shared conversation */}
            <Route
              path="/share/:token"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo conversa compartilhada" />}>
                  <SharedConversationPage />
                </Suspense>
              }
            />

            {/* Mobile */}
            <Route
              path="/mobile/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Mobile" />}>
                  <MobilePage />
                </Suspense>
              }
            />

            {/* Legacy redirects */}
            <Route path="/console/*" element={<Navigate to="/agent-stack" replace />} />
            <Route path="/vault/*" element={<Navigate to="/agent-stack" replace />} />
            <Route path="/market/*" element={<Navigate to="/marketplace" replace />} />
            <Route path="/studio/*" element={<Navigate to="/chat" replace />} />
            <Route path="/scout/*" element={<Navigate to="/chat" replace />} />
            <Route path="/forge/*" element={<Navigate to="/code" replace />} />
            <Route path="/foundation" element={<Navigate to="/agent-stack" replace />} />
            <Route path="/molecules" element={<Navigate to="/agent-stack" replace />} />
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="*" element={<Navigate to="/chat" replace />} />
          </Routes>
          {hasVisitedCowork && (
            <div ref={coworkSurfaceRef} style={isCoworkRoute ? persistentSurfaceStyle : hiddenPersistentSurfaceStyle}>
              <Suspense fallback={<RouteFallback title="Abrindo Cowork" />}>
                <CoworkPage />
              </Suspense>
            </div>
          )}
        </div>
        <MobileDrawerTrigger />
      </div>
    </>
  );
}
