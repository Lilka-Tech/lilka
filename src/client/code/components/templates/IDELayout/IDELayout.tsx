import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import type { ReactNode } from 'react';
import type { PanelVisibility } from '../../../hooks/usePanelLayout';
import './IDELayout.css';

interface IDELayoutProps {
  titleBar: ReactNode;
  activityBar: ReactNode;
  leftSidebar: ReactNode;
  editor: ReactNode;
  bottomPanel: ReactNode;
  rightSidebar: ReactNode;
  statusBar: ReactNode;
  visibility: PanelVisibility;
}

export function IDELayout({
  titleBar, activityBar, leftSidebar, editor, bottomPanel, rightSidebar, statusBar, visibility,
}: IDELayoutProps) {
  return (
    <div className="ide-layout">
      {titleBar}
      <div className="ide-layout__body">
        <div className="ide-layout__activity-bar">{activityBar}</div>
        <Allotment proportionalLayout={false}>
          {visibility.leftSidebar && (
            <Allotment.Pane preferredSize={220} minSize={150} maxSize={500}>
              {leftSidebar}
            </Allotment.Pane>
          )}
          <Allotment.Pane>
            <Allotment vertical proportionalLayout={false}>
              <Allotment.Pane>{editor}</Allotment.Pane>
              {visibility.bottomPanel && (
                <Allotment.Pane preferredSize={160} minSize={100} maxSize={500}>
                  {bottomPanel}
                </Allotment.Pane>
              )}
            </Allotment>
          </Allotment.Pane>
          {visibility.rightSidebar && (
            <Allotment.Pane preferredSize={320} minSize={250} maxSize={600}>
              {rightSidebar}
            </Allotment.Pane>
          )}
        </Allotment>
      </div>
      <div className="ide-layout__status-bar">{statusBar}</div>
    </div>
  );
}
