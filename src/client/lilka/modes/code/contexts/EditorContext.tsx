import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';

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

export function EditorProvider({ children }: { children: ReactNode }) {
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);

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

  return (
    <EditorContext.Provider
      value={{ openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty }}
    >
      {children}
    </EditorContext.Provider>
  );
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
