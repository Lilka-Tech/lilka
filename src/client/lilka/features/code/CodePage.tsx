import { FolderBrowser } from '@client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import { EditorProvider, useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { TerminalProvider } from '@client/lilka/features/code/contexts/TerminalContext';
import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/atoms/Icon';
import { useWorkspaceChrome } from '../../contexts/WorkspaceChromeContext';
import { useWorkspacePreferences } from '../../contexts/WorkspacePreferencesContext';
import { WorkspaceSidebar } from '../../layouts/WorkspaceSidebar';
import { trpc } from '../../service';
import { CodeActivityBar, type CodeActivityPanel } from './components/organisms/CodeActivityBar';
import { CodeChatPanel } from './components/organisms/CodeChatPanel';
import type { CodeWorkspaceChange } from './components/organisms/CodeEditorArea';
import { CodeExplorer } from './components/organisms/CodeExplorer';
import { CodeExplorerPanel } from './components/organisms/CodeExplorerPanel';
import { CodeSearchPanel } from './components/organisms/CodeSearchPanel';
import { CodeTerminalPanel } from './components/organisms/CodeTerminalPanel';

const CodeEditorArea = lazy(() => import('./components/organisms/CodeEditorArea/CodeEditorArea.js').then((module) => ({ default: module.CodeEditorArea })));

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  minHeight: 0,
  background: 'var(--lk-bg-2)',
};

const editorColumnStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const codeMainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const codeContentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  overflow: 'hidden',
};

const landingStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 16,
  padding: 32,
  background: 'var(--lk-bg)',
};

const editorFallbackStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};

const CODE_ACTIVE_PANEL_KEY = 'lilka:code:activePanel';
const CODE_TERMINAL_OPEN_KEY = 'lilka:code:terminalOpen';
const CODE_LEFT_SIDEBAR_OPEN_KEY = 'lilka:code:leftSidebarOpen';
const CODE_CHAT_SIDEBAR_OPEN_KEY = 'lilka:code:chatSidebarOpen';

function readStoredPanel(): CodeActivityPanel {
  try {
    const stored = localStorage.getItem(CODE_ACTIVE_PANEL_KEY);
    if (stored === 'files' || stored === 'search') return stored;
  } catch {
    /* ignore */
  }
  return 'files';
}

function readStoredTerminalOpen(): boolean {
  try {
    return localStorage.getItem(CODE_TERMINAL_OPEN_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredOpenState(key: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    return stored === 'true';
  } catch {
    return fallback;
  }
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('.monaco-editor')) return false;
  return !!target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"]');
}

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

function writeCodeWorkspaceState(activePanel: CodeActivityPanel, terminalOpen: boolean, leftSidebarOpen: boolean, chatSidebarOpen: boolean): void {
  try {
    localStorage.setItem(CODE_ACTIVE_PANEL_KEY, activePanel);
    localStorage.setItem(CODE_TERMINAL_OPEN_KEY, String(terminalOpen));
    localStorage.setItem(CODE_LEFT_SIDEBAR_OPEN_KEY, String(leftSidebarOpen));
    localStorage.setItem(CODE_CHAT_SIDEBAR_OPEN_KEY, String(chatSidebarOpen));
  } catch {
    /* ignore */
  }
}

function parentDirectory(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  if (lastSlash <= 0) return path;
  return path.slice(0, lastSlash);
}

const collapsedChatRailStyle: CSSProperties = {
  width: 44,
  flexShrink: 0,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '8px 0',
};

function Landing() {
  const { setProjectRoot } = useProject();
  const [showBrowser, setShowBrowser] = useState(false);
  const [manualPath, setManualPath] = useState('');

  const handleSelect = useCallback(
    (absolutePath: string) => {
      setProjectRoot(absolutePath);
      setShowBrowser(false);
    },
    [setProjectRoot],
  );

  return (
    <main style={landingStyle} aria-label="Code — open folder">
      {showBrowser && <FolderBrowser onSelect={handleSelect} onCancel={() => setShowBrowser(false)} />}

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 600, color: 'var(--lk-fg)', letterSpacing: -0.2 }}>Lilka Code</div>
        <div style={{ fontSize: 13, color: 'var(--lk-fg-3)', maxWidth: 420, lineHeight: 1.45 }}>
          Abra um projeto para editar arquivos, usar terminal e conversar com agentes no mesmo workspace.
        </div>
      </div>

      <button type="button" className="lk-btn lk-accent" style={{ height: 36, padding: '0 14px', gap: 8 }} onClick={() => setShowBrowser(true)}>
        <Icon name="Folder" size="md" />
        Abrir pasta
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--lk-fg-4)' }}>
        <span style={{ display: 'inline-block', width: 32, height: 1, background: 'var(--lk-border)' }} />
        <span>ou informe o caminho</span>
        <span style={{ display: 'inline-block', width: 32, height: 1, background: 'var(--lk-border)' }} />
      </div>

      <input
        type="text"
        placeholder="/path/to/project"
        value={manualPath}
        onChange={(e) => setManualPath(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && manualPath.trim()) {
            setProjectRoot(manualPath.trim());
          }
        }}
        style={{
          width: 360,
          maxWidth: '80%',
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          padding: '8px 12px',
          background: 'var(--lk-panel)',
          color: 'var(--lk-fg)',
          fontSize: 13,
          fontFamily: 'var(--lk-ff-mono)',
          outline: 'none',
        }}
      />
    </main>
  );
}

function CodePageInner() {
  const { projectRoot, setProjectRoot } = useProject();
  const { activeFilePath } = useEditor();
  const { sidebarCollapsed } = useWorkspaceChrome();
  const { preferences } = useWorkspacePreferences();
  const [activePanel, setActivePanel] = useState<CodeActivityPanel>(readStoredPanel);
  const [terminalOpen, setTerminalOpen] = useState(readStoredTerminalOpen);
  const [terminalPanelMounted, setTerminalPanelMounted] = useState(readStoredTerminalOpen);
  const [terminalFocusSignal, setTerminalFocusSignal] = useState(0);
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(() => readStoredOpenState(CODE_LEFT_SIDEBAR_OPEN_KEY, true));
  const [chatSidebarOpen, setChatSidebarOpen] = useState(() => readStoredOpenState(CODE_CHAT_SIDEBAR_OPEN_KEY, false));
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [explorerRefreshToken, setExplorerRefreshToken] = useState(0);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [pageVisible, setPageVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'));

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((current) => {
      const next = !current;
      if (next) setTerminalPanelMounted(true);
      return next;
    });
  }, []);

  const openOrFocusTerminal = useCallback(() => {
    setTerminalPanelMounted(true);
    setTerminalOpen(true);
    setTerminalFocusSignal((value) => value + 1);
  }, []);

  const handlePanelChange = useCallback((panel: CodeActivityPanel) => {
    setActivePanel(panel);
    setLeftSidebarOpen(true);
  }, []);

  const handleSelectProject = useCallback(
    (absolutePath: string) => {
      setProjectRoot(absolutePath);
      setFolderBrowserOpen(false);
      setActivePanel('files');
      setLeftSidebarOpen(true);
      setExplorerRefreshToken((value) => value + 1);
    },
    [setProjectRoot],
  );

  const handleRefreshExplorer = useCallback(() => {
    setActivePanel('files');
    setLeftSidebarOpen(true);
    setExplorerRefreshToken((value) => value + 1);
  }, []);

  useEffect(() => {
    writeCodeWorkspaceState(activePanel, terminalOpen, leftSidebarOpen, chatSidebarOpen);
  }, [activePanel, terminalOpen, leftSidebarOpen, chatSidebarOpen]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const workspaceWatcherInput = useMemo(() => ({ path: projectRoot ?? '' }), [projectRoot]);
  const workspaceWatcherEnabled = !!projectRoot && pageVisible && !sidebarCollapsed && leftSidebarOpen && activePanel === 'files';

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(workspaceWatcherInput, {
    enabled: workspaceWatcherEnabled,
    onData: () => {
      setExplorerRefreshToken((value) => value + 1);
      setWorkspaceChange((current) => ({ version: (current?.version ?? 0) + 1, changedPaths: [] }));
    },
    onError: (err) => {
      console.warn(`[code] workspace watch failed: ${err.message}`);
    },
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const primaryModifier = isMacPlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (e.key.toLowerCase() === 'j' && primaryModifier && !e.altKey && !e.shiftKey && !isEditableShortcutTarget(e.target)) {
        e.preventDefault();
        openOrFocusTerminal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [openOrFocusTerminal]);

  if (!projectRoot) {
    const codeToolbar = (
      <CodeActivityBar
        activePanel={activePanel}
        onPanelChange={handlePanelChange}
        onSelectFolder={() => setFolderBrowserOpen(true)}
        onRefresh={handleRefreshExplorer}
      />
    );

    return (
      <div className="lk-code-root" style={shellStyle}>
        {folderBrowserOpen && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
        <WorkspaceSidebar title="Code" icon="CodeM" ariaLabel="Arquivos do Code" width={260} minWidth={220} maxWidth={560} headerAccessory={codeToolbar}>
          <CodeExplorerPanel ariaLabel="Arquivos do Code" embedded>
            <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
              Abra um projeto para ativar arquivos, busca, terminal e chat de código.
            </div>
          </CodeExplorerPanel>
        </WorkspaceSidebar>
        <Landing />
      </div>
    );
  }

  const chatBottom = preferences.codeChatPlacement === 'bottom';
  const explorerWidth = activePanel === 'search' ? 320 : 260;
  const terminalCwd = activeFilePath?.startsWith(`${projectRoot.replace(/\/+$/, '')}/`) ? parentDirectory(activeFilePath) : projectRoot;
  const codeToolbar = (
    <CodeActivityBar
      activePanel={activePanel}
      onPanelChange={handlePanelChange}
      onSelectFolder={() => setFolderBrowserOpen(true)}
      onRefresh={handleRefreshExplorer}
      onToggleTerminal={toggleTerminal}
      terminalOpen={terminalOpen}
    />
  );
  const sidebarPanel =
    leftSidebarOpen && activePanel === 'files' ? (
      <CodeExplorer refreshToken={explorerRefreshToken} />
    ) : leftSidebarOpen && activePanel === 'search' ? (
      <CodeSearchPanel />
    ) : (
      <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>Selecione Arquivos ou Busca na barra superior do Code.</div>
    );
  const chatPanel = chatSidebarOpen ? (
    <CodeChatPanel dock={preferences.codeChatPlacement} onClose={() => setChatSidebarOpen(false)} />
  ) : (
    <aside
      className="lk-code-chat-collapsed"
      style={{
        ...collapsedChatRailStyle,
        width: chatBottom ? '100%' : collapsedChatRailStyle.width,
        height: chatBottom ? 42 : undefined,
        borderLeft: preferences.codeChatPlacement === 'right' ? '1px solid var(--lk-border)' : 0,
        borderRight: preferences.codeChatPlacement === 'left' ? '1px solid var(--lk-border)' : 0,
        borderTop: chatBottom ? '1px solid var(--lk-border)' : 0,
        flexDirection: chatBottom ? 'row' : 'column',
        justifyContent: chatBottom ? 'center' : undefined,
      }}
      aria-label="Chat recolhido"
    >
      <button
        type="button"
        className="lk-btn lk-ghost lk-sm lk-icon"
        onClick={() => setChatSidebarOpen(true)}
        aria-controls="code-chat-panel"
        aria-expanded={false}
        aria-label="Abrir chat"
        title="Abrir chat"
      >
        <Icon
          name={preferences.codeChatPlacement === 'left' ? 'PanelLeftOpen' : preferences.codeChatPlacement === 'bottom' ? 'PanelBottomOpen' : 'PanelRightOpen'}
          size="md"
        />
      </button>
    </aside>
  );

  return (
    <div className="lk-code-root" style={shellStyle}>
      {folderBrowserOpen && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
      <WorkspaceSidebar
        title="Code"
        icon="CodeM"
        ariaLabel="Arquivos do Code"
        width={explorerWidth}
        minWidth={220}
        maxWidth={560}
        headerAccessory={codeToolbar}
      >
        <CodeExplorerPanel ariaLabel={activePanel === 'files' ? 'Arquivos do Code' : 'Busca do Code'} embedded>
          {sidebarPanel}
        </CodeExplorerPanel>
      </WorkspaceSidebar>
      <div className="lk-code-main" style={codeMainStyle}>
        <div
          className="lk-code-content"
          style={{
            ...codeContentStyle,
            flexDirection: chatBottom ? 'column' : 'row',
            borderBottom: terminalOpen ? '1px solid var(--lk-border)' : 0,
          }}
        >
          {preferences.codeChatPlacement === 'left' && chatPanel}
          <div className="lk-code-editor-column" style={editorColumnStyle}>
            <Suspense fallback={<div style={editorFallbackStyle}>Carregando editor...</div>}>
              <CodeEditorArea workspaceChange={workspaceChange} />
            </Suspense>
          </div>
          {preferences.codeChatPlacement === 'right' && chatPanel}
          {preferences.codeChatPlacement === 'bottom' && chatPanel}
        </div>
        {projectRoot && terminalPanelMounted && (
          <CodeTerminalPanel open={terminalOpen} dock="bottom" focusSignal={terminalFocusSignal} cwd={terminalCwd} onClose={() => setTerminalOpen(false)} />
        )}
      </div>
    </div>
  );
}

export function CodePage() {
  return (
    <ProjectProvider>
      <EditorProvider>
        <TerminalProvider>
          <CodePageInner />
        </TerminalProvider>
      </EditorProvider>
    </ProjectProvider>
  );
}
