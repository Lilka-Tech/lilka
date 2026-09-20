import type { ReactNode } from 'react';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';

/**
 * Minimal browser chrome for the web harness (WHARN-06).
 *
 * It replaces the desktop `AppShell`: it hosts the harness subtree without the
 * chat surface and without the desktop home/main page. Nothing here renders or
 * routes to chat or home — those remain desktop-exclusive by decision. It still
 * provides `WorkspaceChromeProvider` so the reused harness components that read
 * `useWorkspaceChrome()` behave, but no chat/home affordance is exposed.
 */
export function WebHarnessChrome({ children }: { children: ReactNode }) {
  return (
    <WorkspaceChromeProvider>
      <div data-web-harness-chrome data-chat="omitted" data-home="omitted">
        {children}
      </div>
    </WorkspaceChromeProvider>
  );
}
