import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isScratchDocumentPath, registerScratchDocument } from '@/client/lilka/features/code/utils/scratchDocuments';
import { trpcClient } from '@/client/lilka/service';

// --- Tab types ---

export interface OpenFileTab {
  type: 'file';
  path: string;
  language: string;
  isDirty: boolean;
  changedOnDisk?: boolean;
}

export interface OpenTerminalTab {
  type: 'terminal';
  id: string;
  sessionId: string;
  label: string;
}

export type OpenTab = OpenFileTab | OpenTerminalTab;

/** @deprecated Use OpenFileTab instead. Kept for backward-compat with existing consumers. */
export type OpenFile = OpenFileTab;

// --- Helpers ---

export function isFileTab(tab: OpenTab): tab is OpenFileTab {
  return tab.type === 'file';
}

export function isTerminalTab(tab: OpenTab): tab is OpenTerminalTab {
  return tab.type === 'terminal';
}

/** Unique key for a tab (used in React keys and lookup). */
export function tabKey(tab: OpenTab): string {
  return tab.type === 'file' ? tab.path : `__terminal__/${tab.id}`;
}

// --- Context ---

interface EditorContextValue {
  /** All open tabs in order (files and terminals mixed). */
  openTabs: OpenTab[];
  /** Active tab key (file path or terminal virtual key). */
  activeTabKey: string | null;

  // File operations (backward-compat)
  openFiles: OpenFileTab[];
  activeFilePath: string | null;
  openFile: (path: string) => void;
  openFileInBackground: (path: string) => void;
  closeFile: (path: string) => void;
  closeFiles: (paths: string[]) => void;
  setActiveFile: (path: string) => void;
  markDirty: (path: string, dirty: boolean) => void;
  markChangedOnDisk: (path: string, changed: boolean) => void;
  isWriting: boolean;
  beginWrite: () => () => void;

  // Terminal operations
  openTerminals: OpenTerminalTab[];
  openTerminal: (sessionId: string, label: string, options?: { activate?: boolean }) => void;
  closeTerminal: (id: string) => void;
  closeAllTerminals: () => string[];
  setActiveTab: (key: string) => void;
  openScratchDocument: (title: string, content: string, language?: string) => void;
}

const EditorContext = createContext<EditorContextValue | null>(null);
const CODE_EDITOR_STATE_KEY = 'lilka:code:editor';

export function getEditorStateStorageKey(projectId?: string): string {
  return projectId ? `${CODE_EDITOR_STATE_KEY}:project:${projectId}` : CODE_EDITOR_STATE_KEY;
}

export interface StoredTerminalTab {
  id: string;
  sessionId: string;
  label: string;
}

export interface StoredEditorState {
  openFiles: OpenFileTab[];
  activeFilePath: string | null;
  openTerminals: StoredTerminalTab[];
}

function toInitialTabs(state: StoredEditorState): OpenTab[] {
  return [...state.openFiles, ...state.openTerminals.map((terminal) => ({ type: 'terminal' as const, ...terminal }))];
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

export function parseStoredEditorState(raw: string | null): StoredEditorState {
  try {
    if (!raw) return { openFiles: [], activeFilePath: null, openTerminals: [] };
    const parsed = JSON.parse(raw) as StoredEditorState;
    const openFiles = Array.isArray(parsed.openFiles)
      ? parsed.openFiles
          .filter((file) => typeof file.path === 'string')
          .map((file) => ({ ...file, type: 'file' as const, language: file.language || detectLanguage(file.path), isDirty: false, changedOnDisk: false }))
      : [];
    const openTerminals = Array.isArray(parsed.openTerminals)
      ? parsed.openTerminals.filter(
          (terminal): terminal is StoredTerminalTab =>
            Boolean(terminal) && typeof terminal.id === 'string' && typeof terminal.sessionId === 'string' && typeof terminal.label === 'string',
        )
      : [];
    const storedActivePath = typeof parsed.activeFilePath === 'string' ? parsed.activeFilePath : null;
    const activeFilePath = openFiles.some((file) => file.path === storedActivePath) ? storedActivePath : (openFiles[0]?.path ?? null);
    return { openFiles, activeFilePath, openTerminals };
  } catch {
    return { openFiles: [], activeFilePath: null, openTerminals: [] };
  }
}

function readStoredEditorState(storageKey: string): StoredEditorState {
  return parseStoredEditorState(localStorage.getItem(storageKey));
}

function writeStoredEditorState(storageKey: string, tabs: OpenTab[], activeKey: string | null): void {
  try {
    const openFiles = tabs
      .filter(isFileTab)
      .filter((file) => !isScratchDocumentPath(file.path))
      .map((file) => ({ path: file.path, language: file.language, isDirty: false, changedOnDisk: false }));
    const openTerminals = tabs.filter(isTerminalTab).map((terminal) => ({ id: terminal.id, sessionId: terminal.sessionId, label: terminal.label }));
    const activeFilePath = activeKey && !activeKey.startsWith('__terminal__/') && !isScratchDocumentPath(activeKey) ? activeKey : null;
    localStorage.setItem(storageKey, JSON.stringify({ openFiles, activeFilePath, openTerminals }));
  } catch {
    /* ignore storage failures */
  }
}

let terminalIdCounter = 0;

function nextTerminalId(): string {
  terminalIdCounter += 1;
  return `term-${terminalIdCounter}`;
}

export function EditorProvider({ children, projectId }: { children: ReactNode; projectId?: string }) {
  const storageKey = getEditorStateStorageKey(projectId);
  const [initialEditorState] = useState(() => readStoredEditorState(storageKey));
  const [openTabs, setOpenTabs] = useState<OpenTab[]>(() => toInitialTabs(initialEditorState));
  const [activeTabKey, setActiveTabKey] = useState<string | null>(initialEditorState.activeFilePath);
  const [pendingWrites, setPendingWrites] = useState(0);
  const openTabsRef = useRef(openTabs);
  const activeTabKeyRef = useRef(activeTabKey);

  openTabsRef.current = openTabs;
  activeTabKeyRef.current = activeTabKey;

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    let cancelled = false;
    const terminals = openTabsRef.current.filter(isTerminalTab);
    if (terminals.length === 0) return;

    void trpcClient.terminalRouter.listSessions
      .query()
      .then((sessions) => {
        if (cancelled) return;
        const liveSessionIds = new Set(sessions.map((session) => session.id));
        setOpenTabs((previous) => {
          const next = previous.filter((tab) => !isTerminalTab(tab) || liveSessionIds.has(tab.sessionId));
          if (next.length === previous.length) return previous;

          const currentKey = activeTabKeyRef.current;
          if (currentKey?.startsWith('__terminal__/')) {
            const terminalId = currentKey.slice('__terminal__/'.length);
            if (!next.some((tab) => isTerminalTab(tab) && tab.id === terminalId)) {
              setActiveTabKey(resolveNextActiveKey(previous, next, currentKey));
            }
          }
          return next;
        });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  // Persist (debounced)
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      writeStoredEditorState(storageKey, openTabs, activeTabKey);
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [activeTabKey, openTabs, storageKey]);

  // --- Derived state ---
  const openFiles = openTabs.filter(isFileTab);
  const openTerminals = openTabs.filter(isTerminalTab);
  const activeFilePath = activeTabKey && !activeTabKey.startsWith('__terminal__/') && activeTabKey !== '__explorer__' ? activeTabKey : null;

  // --- File operations ---
  const openFile = useCallback((path: string) => {
    setOpenTabs((prev) => {
      if (prev.some((tab) => isFileTab(tab) && tab.path === path)) return prev;
      return [...prev, { type: 'file', path, language: detectLanguage(path), isDirty: false }];
    });
    setActiveTabKey(path);
  }, []);

  const openFileInBackground = useCallback((path: string) => {
    setOpenTabs((prev) => {
      if (prev.some((tab) => isFileTab(tab) && tab.path === path)) return prev;
      return [...prev, { type: 'file', path, language: detectLanguage(path), isDirty: false }];
    });
  }, []);

  const closeFiles = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const pathsToClose = new Set(paths);
    const currentTabs = openTabsRef.current;
    const nextTabs = currentTabs.filter((tab) => !(isFileTab(tab) && pathsToClose.has(tab.path)));
    const currentKey = activeTabKeyRef.current;
    const nextKey = resolveNextActiveKey(currentTabs, nextTabs, currentKey);
    setOpenTabs(nextTabs);
    setActiveTabKey(nextKey);
  }, []);

  const closeFile = useCallback((path: string) => closeFiles([path]), [closeFiles]);

  const setActiveFile = useCallback((path: string) => setActiveTabKey(path), []);

  const markDirty = useCallback((path: string, dirty: boolean) => {
    setOpenTabs((prev) =>
      prev.map((tab) => {
        if (!isFileTab(tab) || tab.path !== path) return tab;
        const changedOnDisk = dirty ? tab.changedOnDisk : false;
        if (tab.isDirty === dirty && tab.changedOnDisk === changedOnDisk) return tab;
        return { ...tab, isDirty: dirty, changedOnDisk };
      }),
    );
  }, []);

  const markChangedOnDisk = useCallback((path: string, changed: boolean) => {
    setOpenTabs((prev) => prev.map((tab) => (isFileTab(tab) && tab.path === path && tab.changedOnDisk !== changed ? { ...tab, changedOnDisk: changed } : tab)));
  }, []);

  const beginWrite = useCallback(() => {
    let ended = false;
    setPendingWrites((count) => count + 1);
    return () => {
      if (ended) return;
      ended = true;
      setPendingWrites((count) => Math.max(0, count - 1));
    };
  }, []);

  // --- Terminal operations ---
  const openTerminal = useCallback((sessionId: string, label: string, options?: { activate?: boolean }) => {
    const id = nextTerminalId();
    const key = `__terminal__/${id}`;
    setOpenTabs((prev) => [...prev, { type: 'terminal', id, sessionId, label }]);
    if (options?.activate !== false) {
      setActiveTabKey(key);
    }
  }, []);

  const closeTerminal = useCallback((id: string) => {
    const currentTabs = openTabsRef.current;
    const nextTabs = currentTabs.filter((tab) => !(isTerminalTab(tab) && tab.id === id));
    const currentKey = activeTabKeyRef.current;
    const nextKey = resolveNextActiveKey(currentTabs, nextTabs, currentKey);
    setOpenTabs(nextTabs);
    setActiveTabKey(nextKey);
  }, []);

  const closeAllTerminals = useCallback((): string[] => {
    const currentTabs = openTabsRef.current;
    const terminalsToClose = currentTabs.filter(isTerminalTab);
    const sessionIds = terminalsToClose.map((t) => t.sessionId);
    if (terminalsToClose.length === 0) return [];
    const nextTabs = currentTabs.filter(isFileTab);
    const currentKey = activeTabKeyRef.current;
    const nextKey = resolveNextActiveKey(currentTabs, nextTabs, currentKey);
    setOpenTabs(nextTabs);
    setActiveTabKey(nextKey);
    return sessionIds;
  }, []);

  const setActiveTab = useCallback((key: string) => setActiveTabKey(key), []);

  const openScratchDocument = useCallback((title: string, content: string, language = 'plaintext') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const path = registerScratchDocument({ id, title, content, language });
    setOpenTabs((prev) => {
      if (prev.some((tab) => isFileTab(tab) && tab.path === path)) return prev;
      return [...prev, { type: 'file', path, language, isDirty: false }];
    });
    setActiveTabKey(path);
  }, []);

  return (
    <EditorContext.Provider
      value={{
        openTabs,
        activeTabKey,
        openFiles,
        activeFilePath,
        openFile,
        openFileInBackground,
        closeFile,
        closeFiles,
        setActiveFile,
        markDirty,
        markChangedOnDisk,
        isWriting: pendingWrites > 0,
        beginWrite,
        openTerminals,
        openTerminal,
        closeTerminal,
        closeAllTerminals,
        setActiveTab,
        openScratchDocument,
      }}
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

// --- Internal helpers ---

function resolveNextActiveKey(currentTabs: OpenTab[], nextTabs: OpenTab[], currentKey: string | null): string | null {
  if (!currentKey) return nextTabs.length > 0 ? tabKey(nextTabs[0]) : null;
  // If current active tab still exists, keep it.
  if (nextTabs.some((tab) => tabKey(tab) === currentKey)) return currentKey;
  // Otherwise, pick the tab at the same index or the one before.
  const previousIndex = currentTabs.findIndex((tab) => tabKey(tab) === currentKey);
  const candidate = nextTabs[previousIndex] ?? nextTabs[previousIndex - 1] ?? nextTabs[0];
  return candidate ? tabKey(candidate) : null;
}
