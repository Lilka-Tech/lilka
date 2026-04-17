import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import type { ReactNode } from 'react';
import { useCallback, useRef, useState } from 'react';
import type { PanelVisibility } from '@client/lilka/features/code/hooks/usePanelLayout';

interface IdeLayoutProps {
  titleBar: ReactNode;
  activityBar: ReactNode;
  leftSidebar: ReactNode;
  editor: ReactNode;
  bottomPanel: ReactNode;
  rightSidebar: ReactNode;
  visibility: PanelVisibility;
}

export function IDELayout({ titleBar, activityBar, leftSidebar, editor, bottomPanel, rightSidebar, visibility }: IdeLayoutProps) {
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
    <div className="flex h-full w-full flex-col bg-[color:var(--surface-basis)] font-[var(--font-family-base)] text-sm text-[color:var(--on-surface)]">
      {titleBar}
      <div className="flex-shrink-0">{activityBar}</div>
      <div className="flex flex-1 overflow-hidden">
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
        <div className="flex w-full flex-shrink-0 flex-col border-t border-[color:var(--outline-variant)]" style={{ height: bottomHeight }}>
          {/* biome-ignore lint/a11y/useSemanticElements: resize handle needs div for drag logic; role="separator" is ARIA-correct */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-valuenow={bottomHeight}
            aria-valuemin={100}
            aria-valuemax={500}
            aria-label="Bottom panel resizer"
            tabIndex={0}
            className="h-1 flex-shrink-0 cursor-row-resize bg-transparent [transition:background_var(--transition-fast)] hover:bg-[color:var(--outline-variant)]"
            onMouseDown={handleBottomResizeMouseDown}
          />
          {bottomPanel}
        </div>
      )}
    </div>
  );
}
