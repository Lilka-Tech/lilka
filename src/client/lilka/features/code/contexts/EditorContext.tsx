import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

export interface OpenFile {
  path: string;
  language: string;
  isDirty: boolean;
}

interface EditorContextValue {
  openFiles: OpenFile[];
  activeFilePath: string | null;
  openFile: (path: string) => void;
  closeFile: (path: string) => void;
  setActiveFile: (path: string) => void;
  markDirty: (path: string, dirty: boolean) => void;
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
          .map((file) => ({ ...file, language: file.language || detectLanguage(file.path), isDirty: false }))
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
        openFiles: state.openFiles.map((file) => ({ path: file.path, language: file.language, isDirty: false })),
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

  useEffect(() => {
    writeStoredEditorState({ openFiles, activeFilePath });
  }, [activeFilePath, openFiles]);

  const openFile = useCallback((path: string) => {
    setOpenFiles((prev) => {
      if (prev.some((f) => f.path === path)) return prev;
      return [...prev, { path, language: detectLanguage(path), isDirty: false }];
    });
    setActiveFilePath(path);
  }, []);

  const closeFile = useCallback((path: string) => {
    setOpenFiles((prev) => prev.filter((f) => f.path !== path));
    setActiveFilePath((prev) => (prev === path ? null : prev));
  }, []);

  const setActiveFile = useCallback((path: string) => setActiveFilePath(path), []);

  const markDirty = useCallback((path: string, dirty: boolean) => {
    setOpenFiles((prev) => prev.map((f) => (f.path === path ? { ...f, isDirty: dirty } : f)));
  }, []);

  return <EditorContext.Provider value={{ openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty }}>{children}</EditorContext.Provider>;
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
