import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import './MainLayout.css';

export interface MainLayoutProps {
  leftSidebar: React.ReactNode;
  centerWorkspace: React.ReactNode;
  rightSidebar: React.ReactNode;
  overlays?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({
  leftSidebar,
  centerWorkspace,
  rightSidebar,
  overlays,
}) => {
  const { isRightSidebarOpen, toggleRightSidebar } = usePanel();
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
    <div className="lilka-main-layout">
      <div className="layout-content">
        <aside className="layout-left">{leftSidebar}</aside>

        <main className="layout-center">
          <div className="layout-center-content">{centerWorkspace}</div>
        </main>

        <div
          className="layout-resize-handle"
          onMouseDown={handleMouseDown}
          style={{ display: isRightSidebarOpen ? undefined : 'none' }}
        />
        <aside
          className="layout-right"
          style={{
            width: rightWidth,
            display: isRightSidebarOpen ? undefined : 'none',
          }}
        >
          {rightSidebar}
        </aside>
      </div>

      {overlays && <div className="layout-overlays">{overlays}</div>}
    </div>
  );
};
