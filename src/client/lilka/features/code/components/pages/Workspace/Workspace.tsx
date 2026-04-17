import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { useActivityBar } from '@client/lilka/features/code/hooks/useActivityBar';
import { useKeybindings } from '@client/lilka/features/code/hooks/useKeybindings';
import { usePanelLayout } from '@client/lilka/features/code/hooks/usePanelLayout';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';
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
        {showFolderBrowser && <FolderBrowser onSelect={handleFolderSelected} onCancel={handleFolderBrowserCancel} />}
        <div className="film-grain flex h-full w-full flex-col items-center justify-center gap-6 bg-bg px-4 font-sans text-fg">
          <div className="space-y-2 text-center">
            <h2 className="m-0 font-display text-3xl font-normal tracking-tight text-fg">Lilka Code</h2>
            <p className="m-0 font-editorial italic text-fg-muted">Open a project folder to begin composing.</p>
          </div>

          <button
            type="button"
            onClick={handleOpenFolderBrowser}
            className="accent-glow flex cursor-pointer items-center gap-2 rounded-md border-none bg-accent px-6 py-3 font-sans text-sm font-medium text-bg transition-all duration-fast ease-out hover:shadow-glow"
          >
            <Icon name="folder-open" size={16} />
            Open Folder
          </button>

          <div className="flex items-center gap-3 text-xs text-fg-subtle">
            <span className="inline-block h-px w-10 bg-border" />
            <span className="font-editorial italic">or enter path manually</span>
            <span className="inline-block h-px w-10 bg-border" />
          </div>

          <input
            ref={textInputRef}
            type="text"
            placeholder="/path/to/project"
            className="w-full max-w-[360px] rounded-md border border-border bg-surface px-3 py-2 font-sans text-sm text-fg outline-none transition-colors duration-fast ease-out placeholder:text-fg-subtle focus:border-accent"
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
      {showFolderBrowser && <FolderBrowser onSelect={handleFolderSelected} onCancel={handleFolderBrowserCancel} />}
      <IDELayout
        visibility={visibility}
        titleBar={
          <div className="flex h-8 flex-shrink-0 items-center justify-between border-b border-border bg-bg px-3">
            <div className="flex items-center gap-3">
              <span className="font-display text-sm text-fg">Lilka Code</span>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-transparent bg-transparent px-2 py-[2px] font-sans text-xs text-fg-muted transition-colors duration-fast ease-out hover:border-border hover:bg-surface hover:text-fg"
                onClick={handleOpenFolderBrowser}
                title="Switch project folder"
              >
                <Icon name="folder" size={12} />
                <span>{projectName}</span>
                <Icon name="chevron-down" size={10} />
              </button>
            </div>
            <div className="flex items-center gap-1">
              <TitleBarButton label={visibility.leftSidebar ? 'Hide sidebar' : 'Show sidebar'} onClick={toggleLeftSidebar} active={visibility.leftSidebar}>
                <Icon name="panel-left" size={14} />
              </TitleBarButton>
              <TitleBarButton label={visibility.bottomPanel ? 'Hide terminal' : 'Show terminal'} onClick={toggleBottomPanel} active={visibility.bottomPanel}>
                <Icon name="terminal" size={14} />
              </TitleBarButton>
              <TitleBarButton label={visibility.rightSidebar ? 'Hide chat' : 'Show chat'} onClick={toggleRightSidebar} active={visibility.rightSidebar}>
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

function TitleBarButton({ children, label, onClick, active }: { children: React.ReactNode; label: string; onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={cn(
        'flex h-6 w-7 cursor-pointer items-center justify-center rounded-sm border-none bg-transparent text-fg-muted transition-colors duration-fast ease-out hover:bg-surface hover:text-fg',
        active && 'bg-surface text-fg',
      )}
    >
      {children}
    </button>
  );
}
