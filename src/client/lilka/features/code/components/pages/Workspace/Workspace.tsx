import { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { useProject } from '../../../contexts/ProjectContext';
import { useActivityBar } from '../../../hooks/useActivityBar';
import { useKeybindings } from '../../../hooks/useKeybindings';
import { usePanelLayout } from '../../../hooks/usePanelLayout';
import { ActivityBar } from '../../organisms/ActivityBar/ActivityBar';
import { BottomPanel } from '../../organisms/BottomPanel/BottomPanel';
import { EditorArea } from '../../organisms/EditorArea/EditorArea';
import { FolderBrowser } from '../../organisms/FolderBrowser/FolderBrowser';
import { LeftSidebar } from '../../organisms/LeftSidebar/LeftSidebar';
import { ChatPanel } from '../../organisms/RightSidebar/ChatPanel';
import { IDELayout } from '../../templates/IDELayout/IDELayout';

export function Workspace() {
  const { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel } = usePanelLayout();
  const { activePanel, switchPanel } = useActivityBar();
  const { projectRoot, setProjectRoot, projectName } = useProject();
  const [showFolderInput, setShowFolderInput] = useState(!projectRoot);
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const textInputRef = useRef<HTMLInputElement>(null);

  const keybindingActions = useMemo(
    () => ({
      toggleLeftSidebar,
      toggleTerminal: toggleBottomPanel,
      toggleBottomPanel,
      focusFileExplorer: () => switchPanel('files'),
      focusSearch: () => switchPanel('search'),
      focusChat: () => {},
    }),
    [toggleLeftSidebar, toggleBottomPanel, switchPanel],
  );

  useKeybindings(keybindingActions);

  const handleOpenFolderBrowser = useCallback(() => {
    setShowFolderBrowser(true);
  }, []);

  const handleFolderSelected = useCallback(
    (absolutePath: string) => {
      setProjectRoot(absolutePath);
      setShowFolderBrowser(false);
      setShowFolderInput(false);
    },
    [setProjectRoot],
  );

  const handleFolderBrowserCancel = useCallback(() => {
    setShowFolderBrowser(false);
  }, []);

  if (showFolderInput) {
    return (
      <>
        {showFolderBrowser && (
          <FolderBrowser onSelect={handleFolderSelected} onCancel={handleFolderBrowserCancel} />
        )}
        <div className="workspace-welcome">
          <div className="workspace-welcome__header">
            <h2 className="workspace-welcome__title">Lilka Code</h2>
            <p className="workspace-welcome__subtitle">Open a project folder to get started</p>
          </div>

          <button
            type="button"
            onClick={handleOpenFolderBrowser}
            className="workspace-welcome__btn"
          >
            <Icon name="folder-open" size={16} />
            Open Folder
          </button>

          <div className="workspace-welcome__divider">
            <span className="workspace-welcome__divider-line" />
            or enter path manually
            <span className="workspace-welcome__divider-line" />
          </div>

          <input
            ref={textInputRef}
            type="text"
            placeholder="/path/to/project"
            className="workspace-welcome__input"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                setProjectRoot(e.currentTarget.value.trim());
                setShowFolderInput(false);
              }
            }}
          />
        </div>
      </>
    );
  }

  return (
    <>
      {showFolderBrowser && (
        <FolderBrowser onSelect={handleFolderSelected} onCancel={handleFolderBrowserCancel} />
      )}
      <IDELayout
        visibility={visibility}
        titleBar={
          <div className="ide-layout__title-bar">
            <div className="ide-layout__title-bar__brand">
              <span className="ide-layout__title-bar__brand-name">Lilka Code</span>
              <button
                type="button"
                className="ide-layout__title-bar__project-btn"
                onClick={handleOpenFolderBrowser}
                title="Switch project folder"
              >
                <Icon name="folder" size={12} />
                <span>{projectName}</span>
                <Icon name="chevron-down" size={10} />
              </button>
            </div>
            <div className="ide-layout__title-bar__actions">
              <TitleBarButton
                label={visibility.leftSidebar ? 'Hide sidebar' : 'Show sidebar'}
                onClick={toggleLeftSidebar}
                active={visibility.leftSidebar}
              >
                <Icon name="panel-left" size={14} />
              </TitleBarButton>
              <TitleBarButton
                label={visibility.bottomPanel ? 'Hide terminal' : 'Show terminal'}
                onClick={toggleBottomPanel}
                active={visibility.bottomPanel}
              >
                <Icon name="terminal" size={14} />
              </TitleBarButton>
              <TitleBarButton
                label={visibility.rightSidebar ? 'Hide chat' : 'Show chat'}
                onClick={toggleRightSidebar}
                active={visibility.rightSidebar}
              >
                <Icon name="panel-right" size={14} />
              </TitleBarButton>
            </div>
          </div>
        }
        activityBar={<ActivityBar activePanel={activePanel} onPanelChange={switchPanel} />}
        leftSidebar={<LeftSidebar activePanel={activePanel} />}
        editor={<EditorArea onCursorChange={() => {}} />}
        bottomPanel={<BottomPanel onAllClosed={toggleBottomPanel} />}
        rightSidebar={<ChatPanel />}
      />
    </>
  );
}

function TitleBarButton({
  children,
  label,
  onClick,
  active,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  active: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={`ide-layout__title-bar__btn ${active ? 'ide-layout__title-bar__btn--active' : ''}`}
    >
      {children}
    </button>
  );
}
