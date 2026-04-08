import { useMemo, useState } from 'react';
import { IDELayout } from '../../templates/IDELayout/IDELayout';
import { ActivityBar } from '../../organisms/ActivityBar/ActivityBar';
import { StatusBar } from '../../organisms/StatusBar/StatusBar';
import { LeftSidebar } from '../../organisms/LeftSidebar/LeftSidebar';
import { EditorArea } from '../../organisms/EditorArea/EditorArea';
import { BottomPanel } from '../../organisms/BottomPanel/BottomPanel';
import { ChatPanel } from '../../organisms/RightSidebar/ChatPanel';
import { usePanelLayout } from '../../../hooks/usePanelLayout';
import { useActivityBar } from '../../../hooks/useActivityBar';
import { useKeybindings } from '../../../hooks/useKeybindings';
import { useProject } from '../../../contexts/ProjectContext';
import { useEditor } from '../../../contexts/EditorContext';

export function Workspace() {
  const { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel } = usePanelLayout();
  const { activePanel, switchPanel } = useActivityBar();
  const { projectRoot, setProjectRoot, projectName } = useProject();
  const { activeFilePath, openFiles } = useEditor();
  const [cursorPosition, setCursorPosition] = useState<{ line: number; col: number } | null>(null);
  const [showFolderInput, setShowFolderInput] = useState(!projectRoot);

  const activeFile = openFiles.find((f) => f.path === activeFilePath);

  const keybindingActions = useMemo(() => ({
    toggleLeftSidebar,
    toggleTerminal: toggleBottomPanel,
    toggleBottomPanel,
    focusFileExplorer: () => switchPanel('files'),
    focusSearch: () => switchPanel('search'),
    focusChat: () => {},
  }), [toggleLeftSidebar, toggleBottomPanel, switchPanel]);

  useKeybindings(keybindingActions);

  if (showFolderInput) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: '16px',
        background: 'var(--surface-basis)', color: 'var(--on-surface)',
        fontFamily: 'var(--font-family-base)',
      }}>
        <h2 style={{ color: 'var(--on-primary-container)' }}>⬡ Lilka Code</h2>
        <p style={{ color: 'var(--on-surface-variant)' }}>Enter project path to open</p>
        <input type="text" placeholder="/path/to/project"
          style={{
            width: 400, padding: '12px 16px',
            background: 'var(--surface-container-high)', color: 'var(--on-surface)',
            border: '1px solid var(--outline)', borderRadius: 'var(--radius-lg)',
            fontSize: 'var(--text-sm)',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { setProjectRoot(e.currentTarget.value); setShowFolderInput(false); }
          }}
        />
      </div>
    );
  }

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
      activityBar={<ActivityBar activePanel={activePanel} onPanelChange={switchPanel} onSettingsClick={() => {}} />}
      leftSidebar={<LeftSidebar activePanel={activePanel} />}
      editor={<EditorArea onCursorChange={(line, col) => setCursorPosition({ line, col })} />}
      bottomPanel={<BottomPanel />}
      rightSidebar={<ChatPanel />}
      statusBar={<StatusBar projectName={projectName} language={activeFile?.language || ''} cursorPosition={cursorPosition} agentStatus="idle" />}
    />
  );
}
