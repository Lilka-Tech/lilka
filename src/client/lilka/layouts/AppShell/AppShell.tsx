import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { CodeSkeleton } from '@/client/lilka/components/ui/code-skeleton';
import { GenericFeatureSkeleton } from '@/client/lilka/components/ui/generic-feature-skeleton';
import { ModeSwitcher } from '../ModeSwitcher';

const CodePage = lazy(() => import('@client/lilka/features/code/CodePage.js').then((m) => ({ default: m.CodePage })));
const ChatPage = lazy(() => import('@client/lilka/features/chat/ChatPage.js').then((m) => ({ default: m.ChatPage })));
const CoworkPage = lazy(() => import('@client/lilka/features/cowork/CoworkPage.js').then((m) => ({ default: m.CoworkPage })));
const ManagementPage = lazy(() => import('@client/lilka/features/management/ManagementPage.js').then((m) => ({ default: m.ManagementPage })));

export function AppShell() {
  return (
    <div className="flex h-full w-full flex-col bg-[var(--surface-basis)]">
      <header className="z-[var(--z-sticky)] flex h-[38px] flex-shrink-0 items-center justify-between border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-[var(--spacing-4)] shadow-[var(--shadow-sm)]">
        <div className="flex min-w-[120px] items-center gap-[var(--spacing-2)]">
          <span className="font-display italic text-fg text-lg leading-none">
            Lilka<span className="text-accent">.</span>
          </span>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <ModeSwitcher />
        </div>
        <div className="flex min-w-[120px] items-center justify-end gap-[var(--spacing-2)]" />
      </header>
      <main className="flex-1 overflow-hidden">
        <Routes>
          <Route path="/" element={<Navigate to="/code" replace />} />
          <Route
            path="/code"
            element={
              <Suspense fallback={<CodeSkeleton />}>
                <CodePage />
              </Suspense>
            }
          />
          <Route
            path="/chat"
            element={
              <Suspense fallback={<GenericFeatureSkeleton />}>
                <ChatPage />
              </Suspense>
            }
          />
          <Route
            path="/cowork"
            element={
              <Suspense fallback={<GenericFeatureSkeleton />}>
                <CoworkPage />
              </Suspense>
            }
          />
          <Route
            path="/management"
            element={
              <Suspense fallback={<GenericFeatureSkeleton />}>
                <ManagementPage />
              </Suspense>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
