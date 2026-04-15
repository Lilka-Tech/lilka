import { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { cn } from '@/client/lilka/lib/utils';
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
        <div className="flex h-full w-full flex-col items-center justify-center gap-5 bg-[color:var(--surface-basis)] font-[var(--font-family-base)] text-[color:var(--on-surface)]">
          <div className="text-center">
            <h2 className="mb-2 mt-0 text-base font-medium text-[color:var(--on-surface)]">
              Lilka Code
            </h2>
            <p className="m-0 text-sm text-[color:var(--on-surface-variant)]">
              Open a project folder to get started
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenFolderBrowser}
            className="flex cursor-pointer items-center gap-2 rounded-lg border-none bg-primary px-6 py-3 font-[var(--font-family-base)] text-sm font-medium text-[color:var(--on-primary)] [transition:opacity_var(--transition-fast)] hover:opacity-90"
          >
            <Icon name="folder-open" size={16} />
            Open Folder
          </button>

          <div className="flex items-center gap-3 text-xs text-[color:var(--on-surface-variant)]">
            <span className="inline-block h-px w-10 bg-[color:var(--outline-variant)]" />
            or enter path manually
            <span className="inline-block h-px w-10 bg-[color:var(--outline-variant)]" />
          </div>

          <input
            ref={textInputRef}
            type="text"
            placeholder="/path/to/project"
            className="w-[360px] rounded-md border border-[color:var(--outline)] bg-[color:var(--surface-container-high)] px-3 py-2 font-[var(--font-family-base)] text-sm text-[color:var(--on-surface)] outline-none [transition:border-color_var(--transition-fast)] focus:border-[color:var(--on-surface-variant)]"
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
          <div className="flex h-8 flex-shrink-0 items-center justify-between border-b border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)] px-3">
            <div className="flex items-center gap-3">
              <span className="text-[12px] font-medium text-[color:var(--on-surface-variant)]">
                Lilka Code
              </span>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-transparent bg-transparent px-2 py-[2px] font-[var(--font-family-base)] text-xs text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast),border-color_var(--transition-fast),color_var(--transition-fast)] hover:border-[color:var(--outline)] hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]"
                onClick={handleOpenFolderBrowser}
                title="Switch project folder"
              >
                <Icon name="folder" size={12} />
                <span>{projectName}</span>
                <Icon name="chevron-down" size={10} />
              </button>
            </div>
            <div className="flex items-center gap-1">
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
      className={cn(
        'flex h-6 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast),color_var(--transition-fast)] hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]',
        active && 'bg-[color:var(--surface-container-high)]',
      )}
    >
      {children}
    </button>
  );
}
