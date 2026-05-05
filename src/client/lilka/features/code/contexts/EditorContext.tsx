import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';

export interface OpenFile {
  path: string;
  language: string;
  isDirty: boolean;
  changedOnDisk?: boolean;
}

interface EditorContextValue {
  openFiles: OpenFile[];
  activeFilePath: string | null;
  openFile: (path: string) => void;
  closeFile: (path: string) => void;
  closeFiles: (paths: string[]) => void;
  setActiveFile: (path: string) => void;
  markDirty: (path: string, dirty: boolean) => void;
  markChangedOnDisk: (path: string, changed: boolean) => void;
}

const EditorContext = createContext<EditorContextValue | null>(null);
const CODE_EDITOR_STATE_KEY = 'lilka:code:editor';

interface StoredEditorState {
  openFiles: OpenFile[];
  activeFilePath: string | null;
}

function detectLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    jsx: 'javascriptreact',
    json: 'json',
    css: 'css',
    html: 'html',
    md: 'markdown',
    yaml: 'yaml',
    yml: 'yaml',
    py: 'python',
    rs: 'rust',
    go: 'go',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
  };
  return map[ext] || 'plaintext';
}

function readStoredEditorState(): StoredEditorState {
  try {
    const raw = localStorage.getItem(CODE_EDITOR_STATE_KEY);
    if (!raw) return { openFiles: [], activeFilePath: null };
    const parsed = JSON.parse(raw) as StoredEditorState;
    const openFiles = Array.isArray(parsed.openFiles)
      ? parsed.openFiles
          .filter((file) => typeof file.path === 'string')
          .map((file) => ({ ...file, language: file.language || detectLanguage(file.path), isDirty: false, changedOnDisk: false }))
      : [];
    const activeFilePath =
      typeof parsed.activeFilePath === 'string' && openFiles.some((file) => file.path === parsed.activeFilePath) ? parsed.activeFilePath : null;
    return { openFiles, activeFilePath };
  } catch {
    return { openFiles: [], activeFilePath: null };
  }
}

function writeStoredEditorState(state: StoredEditorState): void {
  try {
    localStorage.setItem(
      CODE_EDITOR_STATE_KEY,
      JSON.stringify({
        openFiles: state.openFiles.map((file) => ({ path: file.path, language: file.language, isDirty: false, changedOnDisk: false })),
        activeFilePath: state.activeFilePath,
      }),
    );
  } catch {
    /* ignore storage failures */
  }
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [openFiles, setOpenFiles] = useState<OpenFile[]>(() => readStoredEditorState().openFiles);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(() => readStoredEditorState().activeFilePath);
  const openFilesRef = useRef(openFiles);
  const activeFilePathRef = useRef(activeFilePath);

  openFilesRef.current = openFiles;
  activeFilePathRef.current = activeFilePath;

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      writeStoredEditorState({ openFiles, activeFilePath });
    }, 250);

    return () => window.clearTimeout(timeoutId);
  }, [activeFilePath, openFiles]);

  const openFile = useCallback((path: string) => {
    setOpenFiles((prev) => {
      if (prev.some((f) => f.path === path)) return prev;
      return [...prev, { path, language: detectLanguage(path), isDirty: false }];
    });
    setActiveFilePath(path);
  }, []);

  const closeFiles = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const pathsToClose = new Set(paths);
    const currentOpenFiles = openFilesRef.current;
    const nextOpenFiles = currentOpenFiles.filter((file) => !pathsToClose.has(file.path));
    const currentActiveFilePath = activeFilePathRef.current;
    const nextActiveFilePath =
      currentActiveFilePath && nextOpenFiles.some((file) => file.path === currentActiveFilePath)
        ? currentActiveFilePath
        : (() => {
            if (!currentActiveFilePath) return nextOpenFiles[0]?.path ?? null;
            const previousActiveIndex = currentOpenFiles.findIndex((file) => file.path === currentActiveFilePath);
            return nextOpenFiles[previousActiveIndex]?.path ?? nextOpenFiles[previousActiveIndex - 1]?.path ?? nextOpenFiles[0]?.path ?? null;
          })();

    setOpenFiles(nextOpenFiles);
    setActiveFilePath(nextActiveFilePath);
  }, []);

  const closeFile = useCallback((path: string) => closeFiles([path]), [closeFiles]);

  const setActiveFile = useCallback((path: string) => setActiveFilePath(path), []);

  const markDirty = useCallback((path: string, dirty: boolean) => {
    setOpenFiles((prev) =>
      prev.map((f) => {
        if (f.path !== path) return f;
        const changedOnDisk = dirty ? f.changedOnDisk : false;
        if (f.isDirty === dirty && f.changedOnDisk === changedOnDisk) return f;
        return { ...f, isDirty: dirty, changedOnDisk };
      }),
    );
  }, []);

  const markChangedOnDisk = useCallback((path: string, changed: boolean) => {
    setOpenFiles((prev) => prev.map((f) => (f.path === path && f.changedOnDisk !== changed ? { ...f, changedOnDisk: changed } : f)));
  }, []);

  return (
    <EditorContext.Provider value={{ openFiles, activeFilePath, openFile, closeFile, closeFiles, setActiveFile, markDirty, markChangedOnDisk }}>
      {children}
    </EditorContext.Provider>
  );
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
