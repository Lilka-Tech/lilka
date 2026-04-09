import { useEditor } from '../contexts/EditorContext';

export function useEditorTabs() {
  const { openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty } = useEditor();

  const closeOtherTabs = (keepPath: string) => {
    for (const file of openFiles) {
      if (file.path !== keepPath) closeFile(file.path);
    }
  };

  const closeAllTabs = () => {
    for (const file of openFiles) closeFile(file.path);
  };

  return {
    openFiles,
    activeFilePath,
    openFile,
    closeFile,
    setActiveFile,
    markDirty,
    closeOtherTabs,
    closeAllTabs,
  };
}
