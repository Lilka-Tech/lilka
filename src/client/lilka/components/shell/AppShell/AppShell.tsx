import { useAppMode } from '@client/lilka/contexts/AppModeContext';
import { type ComponentType, lazy, Suspense } from 'react';
import { ModeSwitcher } from '../ModeSwitcher';
import './AppShell.css';

const lazyImport = <T extends ComponentType<unknown>>(importFn: () => Promise<{ default: T }>) =>
  lazy(importFn);

const CodeView = lazyImport(() =>
  import('@client/lilka/features/code/CodeView.js').then((m) => ({ default: m.CodeView })),
);
const ChatView = lazyImport(() =>
  import('@client/lilka/features/chat/ChatView.js').then((m) => ({ default: m.ChatView })),
);
const CoworkView = lazyImport(() =>
  import('@client/lilka/features/cowork/CoworkView.js').then((m) => ({ default: m.CoworkView })),
);
const ManagementView = lazyImport(() =>
  import('@client/lilka/features/management/ManagementView.js').then((m) => ({
    default: m.ManagementView,
  })),
);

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
