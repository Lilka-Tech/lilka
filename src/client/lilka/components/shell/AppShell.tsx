import { lazy, Suspense } from 'react';
import { useAppMode } from '../../contexts/AppModeContext';
import { ModeSwitcher } from './ModeSwitcher';
import './AppShell.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lazyImport = (importFn: () => Promise<any>) => lazy(importFn);

const CodeView = lazyImport(() => import('../../features/code/CodeView.js'));
const ChatView = lazyImport(() => import('../../features/chat/ChatView.js'));
const CoworkView = lazyImport(() => import('../../features/cowork/CoworkView.js'));
const ManagementView = lazyImport(() => import('../../features/management/ManagementView.js'));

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
          <span className="app-shell__brand">Lilka</span>
        </div>
        <div className="app-shell__header-center">
          <ModeSwitcher />
        </div>
        <div className="app-shell__header-right"></div>
      </header>
      <main className="app-shell__content">
        <Suspense fallback={<LoadingFallback />}>
          <ActiveView />
        </Suspense>
      </main>
    </div>
  );
}
