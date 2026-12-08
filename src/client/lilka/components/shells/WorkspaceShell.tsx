import { type CSSProperties, createContext, type ReactNode, useContext } from 'react';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';

/** Nested shells reuse the outermost background canvas instead of stacking copies. */
const BackgroundCanvasHostContext = createContext(false);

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
  backgroundColor: 'transparent',
  position: 'relative',
};

const canvasHostStyle: CSSProperties = {
  position: 'relative',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
};

const canvasLayerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 0,
  pointerEvents: 'none',
};

const foregroundStyle: CSSProperties = {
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
  [data-context-nav] [data-label] { white-space: normal; overflow-wrap: normal; }
  [data-context-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-resource-explorer] { display: none; }
}
`;

export interface WorkspaceShellProps {
  /** Custom responsive CSS to inject. Uses the default responsive behavior when omitted. */
  responsiveCss?: string;
  /** App surface key; each surface renders a distinct variation of the active background. */
  surface?: string;
  children: ReactNode;
}

export function WorkspaceShell({ responsiveCss, surface, children }: WorkspaceShellProps) {
  const hasBackgroundHost = useContext(BackgroundCanvasHostContext);
  return (
    <div style={rootStyle}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static responsive CSS, no user input */}
      <style dangerouslySetInnerHTML={{ __html: responsiveCss ?? RESPONSIVE_CSS }} />
      <div data-background-canvas-content style={canvasHostStyle}>
        {hasBackgroundHost ? null : (
          <div style={canvasLayerStyle} aria-hidden="true">
            <BackgroundCanvas surface={surface} />
          </div>
        )}
        <BackgroundCanvasHostContext.Provider value={true}>
          <div style={foregroundStyle}>{children}</div>
        </BackgroundCanvasHostContext.Provider>
      </div>
    </div>
  );
}

/** Foreground flex row when a parent already hosts {@link BackgroundCanvas}. */
const embeddedFrameStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
  background: 'transparent',
  position: 'relative',
};

export function WorkspaceShellFrame({ children }: { children: ReactNode }) {
  return <div style={embeddedFrameStyle}>{children}</div>;
}

export function WorkspaceShellOrFrame({ embedded, responsiveCss, children }: WorkspaceShellProps & { embedded?: boolean }) {
  if (embedded) return <WorkspaceShellFrame>{children}</WorkspaceShellFrame>;
  return <WorkspaceShell responsiveCss={responsiveCss}>{children}</WorkspaceShell>;
}
