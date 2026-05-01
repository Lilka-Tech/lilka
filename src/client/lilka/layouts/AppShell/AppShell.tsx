import type { CSSProperties } from 'react';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { APP_MODES, type AppMode, AppModeProvider, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ThemeProvider } from '@/client/lilka/contexts/ThemeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/client/lilka/layouts/ConsoleSidebar';
import { MobileDrawerTrigger } from '@/client/lilka/layouts/MobileDrawerTrigger';
import { isElectron } from '@/client/lilka/lib/electron';

const ConsolePage = lazy(() => import('@/client/lilka/features/console/index.js').then((m) => ({ default: m.ConsolePage })));
const ChatPage = lazy(() => import('@/client/lilka/features/chat/index.js').then((m) => ({ default: m.ChatPage })));
const SharedConversationPage = lazy(() =>
  import('@/client/lilka/features/chat/SharedConversationPage.js').then((m) => ({ default: m.SharedConversationPage })),
);
const CoworkPage = lazy(() => import('@/client/lilka/features/cowork/index.js').then((m) => ({ default: m.CoworkPage })));
const CodePage = lazy(() => import('@/client/lilka/features/code/index.js').then((m) => ({ default: m.CodePage })));

const isAppMode = (value: string): value is AppMode => (APP_MODES as readonly string[]).includes(value);

const shellStyle: CSSProperties = {
  flexDirection: 'column',
};

const routeContainerStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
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

const fallbackPanelStyle: CSSProperties = {
  width: 'min(420px, 100%)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const fallbackLineStyle: CSSProperties = {
  height: 8,
  borderRadius: 999,
  background: 'var(--lk-border)',
  opacity: 0.65,
};

function RouteFallback({ title, message = 'Preparando a tela solicitada.' }: { title: string; message?: string }) {
  return (
    <div style={fallbackStyle} aria-live="polite" aria-busy="true">
      <div style={fallbackPanelStyle}>
        <div style={{ color: 'var(--lk-fg)', fontSize: 13, fontWeight: 600 }}>{title}</div>
        <div>{message}</div>
        <div style={{ ...fallbackLineStyle, width: '100%' }} />
        <div style={{ ...fallbackLineStyle, width: '72%' }} />
      </div>
    </div>
  );
}

/**
 * Keeps the `/<mode>` URL segment in sync with AppModeContext, so deep links
 * and browser back/forward align with the global navigation rail.
 */
function ModeRouteSync() {
  const location = useLocation();
  const { mode, setMode } = useAppMode();

  useEffect(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    const candidate = segments[0];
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
            <AppShellRoutes />
          </AppModeProvider>
        </WorkspaceChromeProvider>
      </WorkspacePreferencesProvider>
    </ThemeProvider>
  );
}

function AppShellRoutes() {
  const { mode, setMode } = useAppMode();
  const navigate = useNavigate();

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
      if (mode !== 'console') {
        setMode('console');
        navigate('/console');
      }
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
      }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, navigate, setMode]);

  return (
    <>
      <ModeRouteSync />
      <div className="lk-shell" style={shellStyle}>
        <div style={routeContainerStyle}>
          <Routes>
            <Route
              path="/console/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Console" message="Carregando ferramentas e configurações." />}>
                  <ConsolePage />
                </Suspense>
              }
            />
            <Route
              path="/chat/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Chat" message="Preparando conversas e contexto." />}>
                  <ChatPage />
                </Suspense>
              }
            />
            <Route
              path="/share/:token"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo conversa compartilhada" message="Validando o link recebido." />}>
                  <SharedConversationPage />
                </Suspense>
              }
            />
            <Route
              path="/cowork/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Cowork" message="Preparando arquivos e colaboração." />}>
                  <CoworkPage />
                </Suspense>
              }
            />
            <Route
              path="/code/*"
              element={
                <Suspense fallback={<RouteFallback title="Abrindo Code" message="Montando o workspace de desenvolvimento." />}>
                  <CodePage />
                </Suspense>
              }
            />
            <Route path="/foundation" element={<Navigate to="/console" replace />} />
            <Route path="/molecules" element={<Navigate to="/console" replace />} />
            <Route path="/" element={<Navigate to="/console" replace />} />
            <Route path="*" element={<Navigate to="/console" replace />} />
          </Routes>
        </div>
        <MobileDrawerTrigger />
      </div>
    </>
  );
}
