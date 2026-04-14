import { useCallback, useEffect } from 'react';
import { useEditorTabs } from '../../../hooks/useEditorTabs';
import { useMonacoEditor } from '../../../hooks/useMonacoEditor';
import { TabBar } from './TabBar';
import './EditorArea.css';

interface EditorAreaProps {
  onCursorChange?: (line: number, col: number) => void;
}

export function EditorArea({ onCursorChange }: EditorAreaProps) {
  const { openFiles, activeFilePath, setActiveFile, closeFile, markDirty } = useEditorTabs();

  const onContentChange = useCallback(
    (path: string) => {
      markDirty(path, true);
    },
    [markDirty],
  );

  const {
    containerRef,
    openFile: monacoOpen,
    closeFile: monacoClose,
    getContent,
  } = useMonacoEditor({
    onCursorChange,
    onContentChange,
  });

  useEffect(() => {
    if (!activeFilePath) return;

    const file = openFiles.find((f) => f.path === activeFilePath);
    if (!file) return;

    const existingContent = getContent(activeFilePath);
    if (existingContent !== null) {
      monacoOpen(activeFilePath, existingContent, file.language);
      return;
    }

    fetch(
      `/trpc/filesystemRouter.readFile?input=${encodeURIComponent(JSON.stringify(activeFilePath))}`,
    )
      .then((res) => res.json())
      .then((data) => {
        const content = data?.result?.data ?? '';
        monacoOpen(activeFilePath, content, file.language);
      });
  }, [activeFilePath]);

  const handleCloseTab = useCallback(
    (path: string) => {
      monacoClose(path);
      closeFile(path);
    },
    [closeFile, monacoClose],
  );

  return (
    <div className="editor-area">
      <TabBar
        tabs={openFiles}
        activeFilePath={activeFilePath}
        onTabClick={setActiveFile}
        onTabClose={handleCloseTab}
      />
      <div className="editor-area__monaco" ref={containerRef} />
      {openFiles.length === 0 && (
        <div className="editor-area__empty">
          <p>Open a file from the explorer to start editing</p>
          <p className="editor-area__shortcut">Ctrl+P to quick open</p>
        </div>
      )}
    </div>
  );
}
