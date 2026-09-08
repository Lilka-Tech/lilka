import type { CSSProperties, ReactNode } from 'react';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';

/**
 * The outermost 3-column layout shell used across Workshop, Harness, Console, and Marketplace.
 * Provides the root flex container with responsive CSS and consistent background.
 */

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
  backgroundColor: 'var(--lk-bg)',
  position: 'relative',
  isolation: 'isolate',
};

const contentStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  background: 'transparent',
};

const RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-context-nav] { width: 80px !important; min-width: 80px !important; }
  [data-context-nav] [data-label] { white-space: normal; overflow-wrap: anywhere; }
  [data-context-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-resource-explorer] { display: none; }
}
`;

export interface WorkspaceShellProps {
  /** Custom responsive CSS to inject. Uses the default responsive behavior when omitted. */
  responsiveCss?: string;
  children: ReactNode;
}

export function WorkspaceShell({ responsiveCss, children }: WorkspaceShellProps) {
  return (
    <div style={rootStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: responsiveCss ?? RESPONSIVE_CSS }} />
      <BackgroundCanvas />
      <div data-background-canvas-content style={contentStyle}>
        {children}
      </div>
    </div>
  );
}
