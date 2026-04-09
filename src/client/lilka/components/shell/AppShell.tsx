import { Suspense, lazy } from 'react';
import { useAppMode } from '../../contexts/AppModeContext';
import { ModeSwitcher } from './ModeSwitcher';
import './AppShell.css';

const CodeView = lazy(() => import('../../modes/code/CodeView'));
const ChatView = lazy(() => import('../../modes/chat/ChatView'));
const CoworkView = lazy(() => import('../../modes/cowork/CoworkView'));
const ManagementView = lazy(() => import('../../modes/management/ManagementView'));

const MODE_VIEWS = {
  code: CodeView,
  chat: ChatView,
  cowork: CoworkView,
  management: ManagementView,
} as const;

function LoadingFallback() {
  return (
    <div className="flex-center" style={{ height: '100%', color: 'var(--on-surface-variant)' }}>
      Loading...
    </div>
  );
}

export function AppShell() {
  const { activeMode } = useAppMode();
  const ActiveView = MODE_VIEWS[activeMode];

  return (
    <div className="app-shell">
      <header className="app-shell__header">
        <div className="app-shell__header-left">
          <span className="app-shell__brand">⬡ Lilka</span>
        </div>
        <div className="app-shell__header-center">
          <ModeSwitcher />
        </div>
        <div className="app-shell__header-right">
        </div>
      </header>
      <main className="app-shell__content">
        <Suspense fallback={<LoadingFallback />}>
          <ActiveView />
        </Suspense>
      </main>
    </div>
  );
}
