import { useEditorTabs } from '@client/lilka/features/code/hooks/useEditorTabs';
import { useMonacoEditor } from '@client/lilka/features/code/hooks/useMonacoEditor';
import { useCallback, useEffect } from 'react';
import { trpcClient } from '@/client/lilka/service';
import { TabBar } from './TabBar';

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

    trpcClient.filesystemRouter.readFile.query({ path: activeFilePath }).then((content) => {
      monacoOpen(activeFilePath, content ?? '', file.language);
    });
  }, [activeFilePath, getContent, monacoOpen, openFiles.find]);

  const handleCloseTab = useCallback(
    (path: string) => {
      monacoClose(path);
      closeFile(path);
    },
    [closeFile, monacoClose],
  );

  return (
    <div className="relative flex h-full flex-col bg-[color:var(--surface-container)]">
      <TabBar tabs={openFiles} activeFilePath={activeFilePath} onTabClick={setActiveFile} onTabClose={handleCloseTab} />
      <div className="min-h-0 flex-1" ref={containerRef} />
      {openFiles.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-[color:var(--on-surface-variant)]">
          <p>Open a file from the explorer to start editing</p>
          <p className="text-xs text-[color:var(--on-surface-variant)] opacity-60">Ctrl+P to quick open</p>
        </div>
      )}
    </div>
  );
}
