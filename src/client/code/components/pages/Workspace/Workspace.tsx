import { IDELayout } from '../../templates/IDELayout/IDELayout';
import { ActivityBar } from '../../organisms/ActivityBar/ActivityBar';
import { StatusBar } from '../../organisms/StatusBar/StatusBar';
import { usePanelLayout } from '../../../hooks/usePanelLayout';
import { useActivityBar } from '../../../hooks/useActivityBar';
import { useProject } from '../../../contexts/ProjectContext';

export function Workspace() {
  const { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel } = usePanelLayout();
  const { activePanel, switchPanel } = useActivityBar();
  const { projectName } = useProject();

  return (
    <IDELayout
      visibility={visibility}
      titleBar={
        <div className="ide-layout__title-bar">
          <div className="ide-layout__title-bar__brand">
            <span className="ide-layout__title-bar__brand-name">⬡ Lilka Code</span>
            <span className="ide-layout__title-bar__project">{projectName}</span>
          </div>
        </div>
      }
      activityBar={
        <ActivityBar activePanel={activePanel} onPanelChange={switchPanel} onSettingsClick={() => {}} />
      }
      leftSidebar={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>Left Sidebar — {activePanel}</div>
      }
      editor={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          Editor Area (Monaco will go here)
        </div>
      }
      bottomPanel={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>Bottom Panel (Terminal will go here)</div>
      }
      rightSidebar={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>Chat Panel (will go here)</div>
      }
      statusBar={
        <StatusBar projectName={projectName} language="" cursorPosition={null} agentStatus="idle" />
      }
    />
  );
}
