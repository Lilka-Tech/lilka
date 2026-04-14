import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import type { ReactNode } from 'react';
import { useCallback, useRef, useState } from 'react';
import type { PanelVisibility } from '../../../hooks/usePanelLayout';
import './IDELayout.css';

interface IDELayoutProps {
  titleBar: ReactNode;
  activityBar: ReactNode;
  leftSidebar: ReactNode;
  editor: ReactNode;
  bottomPanel: ReactNode;
  rightSidebar: ReactNode;
  visibility: PanelVisibility;
}

export function IDELayout({
  titleBar,
  activityBar,
  leftSidebar,
  editor,
  bottomPanel,
  rightSidebar,
  visibility,
}: IDELayoutProps) {
  const [bottomHeight, setBottomHeight] = useState(180);
  const isDragging = useRef(false);

  const handleBottomResizeMouseDown = useCallback(() => {
    isDragging.current = true;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newHeight = window.innerHeight - e.clientY;
      setBottomHeight(Math.max(100, Math.min(500, newHeight)));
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
    <div className="ide-layout">
      {titleBar}
      <div className="ide-layout__activity-bar">{activityBar}</div>
      <div className="ide-layout__body">
        <Allotment proportionalLayout={false}>
          {visibility.leftSidebar && (
            <Allotment.Pane preferredSize={220} minSize={150} maxSize={500}>
              {leftSidebar}
            </Allotment.Pane>
          )}
          <Allotment.Pane>{editor}</Allotment.Pane>
          {visibility.rightSidebar && (
            <Allotment.Pane preferredSize={320} minSize={250} maxSize={600}>
              {rightSidebar}
            </Allotment.Pane>
          )}
        </Allotment>
      </div>
      {visibility.bottomPanel && (
        <div className="ide-layout__bottom-panel" style={{ height: bottomHeight }}>
          <div
            className="ide-layout__bottom-resize-handle"
            onMouseDown={handleBottomResizeMouseDown}
          />
          {bottomPanel}
        </div>
      )}
    </div>
  );
}
