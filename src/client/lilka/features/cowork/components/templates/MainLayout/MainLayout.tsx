import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';

export interface MainLayoutProps {
  leftSidebar: React.ReactNode;
  centerWorkspace: React.ReactNode;
  rightSidebar: React.ReactNode;
  overlays?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ leftSidebar, centerWorkspace, rightSidebar, overlays }) => {
  const { isRightSidebarOpen } = usePanel();
  const [rightWidth, setRightWidth] = useState(320);
  const isDragging = useRef(false);

  const handleMouseDown = useCallback(() => {
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = window.innerWidth - e.clientX;
      setRightWidth(Math.max(240, Math.min(600, newWidth)));
    };

    const handleMouseUp = () => {
      isDragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-basis">
      <div className="relative z-[1] flex h-full w-full">
        <aside className="w-[180px] shrink-0 overflow-hidden border-r border-[var(--outline-variant)] transition-[width,opacity] duration-[var(--transition-base)]">
          {leftSidebar}
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{centerWorkspace}</div>
        </main>

        {/* biome-ignore lint/a11y/useSemanticElements: resize handle needs div for drag; role="separator" is ARIA-correct */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar barra lateral direita"
          aria-valuenow={rightWidth}
          aria-valuemin={200}
          aria-valuemax={800}
          tabIndex={0}
          className="relative z-[2] w-1 shrink-0 cursor-col-resize bg-transparent transition-colors duration-[var(--transition-fast)] hover:bg-[var(--on-surface-variant)] active:bg-[var(--on-surface-variant)]"
          onMouseDown={handleMouseDown}
          style={{ display: isRightSidebarOpen ? undefined : 'none' }}
        />
        <aside
          className="shrink-0 overflow-hidden border-l border-[var(--outline-variant)] transition-[width,opacity] duration-[var(--transition-base)]"
          style={{
            width: rightWidth,
            display: isRightSidebarOpen ? undefined : 'none',
          }}
        >
          {rightSidebar}
        </aside>
      </div>

      {overlays && <div className="pointer-events-none absolute inset-0 z-[9000] [&>*]:pointer-events-auto">{overlays}</div>}
    </div>
  );
};
