import { useAppMode } from '@client/lilka/contexts/AppModeContext';
import { type ComponentType, lazy, Suspense } from 'react';
import { ModeSwitcher } from '../ModeSwitcher';

const CodeView = lazy(
  () =>
    import('@client/lilka/features/code/CodeView.js') as unknown as Promise<{
      default: ComponentType;
    }>,
);
const ChatView = lazy(
  () =>
    import('@client/lilka/features/chat/ChatView.js') as unknown as Promise<{
      default: ComponentType;
    }>,
);
const CoworkView = lazy(
  () =>
    import('@client/lilka/features/cowork/CoworkView.js') as unknown as Promise<{
      default: ComponentType;
    }>,
);
const ManagementView = lazy(
  () =>
    import('@client/lilka/features/management/ManagementView.js') as unknown as Promise<{
      default: ComponentType;
    }>,
);

const MODE_VIEWS = {
  code: CodeView,
  chat: ChatView,
  cowork: CoworkView,
  management: ManagementView,
} as const;

function LoadingFallback() {
  return (
    <div className="flex h-full items-center justify-center text-[var(--on-surface-variant)]">
      Loading...
    </div>
  );
}

export function AppShell() {
  const { activeMode } = useAppMode();
  const ActiveView = MODE_VIEWS[activeMode];

  return (
    <div className="flex h-full w-full flex-col bg-[var(--surface-basis)]">
      <header className="z-[var(--z-sticky)] flex h-[38px] flex-shrink-0 items-center justify-between border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-[var(--spacing-4)] shadow-[var(--shadow-sm)]">
        <div className="flex min-w-[120px] items-center gap-[var(--spacing-2)]">
          <span className="font-mono text-[12px] font-medium lowercase tracking-[0.06em] text-[var(--on-surface-variant)]">
            Lilka
          </span>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <ModeSwitcher />
        </div>
        <div className="flex min-w-[120px] items-center justify-end gap-[var(--spacing-2)]" />
      </header>
      <main className="flex-1 overflow-hidden">
        <Suspense fallback={<LoadingFallback />}>
          <ActiveView />
        </Suspense>
      </main>
    </div>
  );
}
