import { FolderBrowser } from '@client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import { EditorProvider, useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { TerminalProvider } from '@client/lilka/features/code/contexts/TerminalContext';
import { type CSSProperties, type FormEvent, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/atoms/Icon';
import { GlobalWorkspaceNotice } from '../../components/molecules/GlobalWorkspaceNotice';
import { EmptyState } from '../../components/ui/empty-state';
import { InlineStatus } from '../../components/ui/inline-status';
import { useWorkspaceChrome } from '../../contexts/WorkspaceChromeContext';
import { useWorkspacePreferences } from '../../contexts/WorkspacePreferencesContext';
import { WorkspaceSidebar } from '../../layouts/WorkspaceSidebar';
import { trpc } from '../../service';
import type { ProjectScopedPageProps } from '../projects/types';
import { useProjectWorkspaceRoot } from '../projects/hooks/useProjectWorkspaceRoot';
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
  minHeight: 0,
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
  padding: 12,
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

const mobileToolbarStyle: CSSProperties = {
  display: 'none',
  alignItems: 'center',
  gap: 6,
  minHeight: 52,
  padding: '4px 8px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  overflowX: 'auto',
  scrollbarWidth: 'none',
};

const mobileToolbarButtonStyle: CSSProperties = {
  minWidth: 44,
  width: 44,
  height: 44,
  borderRadius: 6,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  flex: '0 0 auto',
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

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const nextPath = manualPath.trim();
      if (!nextPath) return;
      setProjectRoot(nextPath);
    },
    [manualPath, setProjectRoot],
  );

  return (
    <main style={landingStyle} aria-label="Abrir pasta no Code">
      <h1 className="lk-sr-only">Lilka Code</h1>
      {showBrowser && <FolderBrowser onSelect={handleSelect} onCancel={() => setShowBrowser(false)} />}

      <EmptyState
        icon="CodeM"
        title="Lilka Code"
        description="Abra um projeto para editar arquivos, usar terminal e conversar com agentes no mesmo workspace."
        density="fill"
        actions={[{ label: 'Escolher pasta', variant: 'primary', onClick: () => setShowBrowser(true) }]}
      >
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, width: 'min(520px, 100%)' }}>
          <label className="lk-sr-only" htmlFor="code-project-path">
            Caminho absoluto do projeto
          </label>
          <input
            id="code-project-path"
            type="text"
            aria-label="Caminho absoluto do projeto"
            placeholder="/path/to/project"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            style={{
              flex: '1 1 260px',
              minWidth: 0,
              height: 44,
              minHeight: 44,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: '0 12px',
              background: 'var(--lk-panel)',
              color: 'var(--lk-fg)',
              fontSize: 13,
              fontFamily: 'var(--lk-ff-mono)',
              outline: 'none',
            }}
          />
          <button type="submit" className="lk-btn lk-ghost" style={{ minHeight: 44, padding: '0 12px' }} disabled={!manualPath.trim()}>
            Abrir caminho
          </button>
        </form>
      </EmptyState>
    </main>
  );
}

function CodePageInner({ projectScope = null }: ProjectScopedPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [harnessConversationId, setHarnessConversationId] = useState<string | null>(null);
  const { projectRoot, setProjectRoot } = useProject();
  const linkedProjectRoot = useProjectWorkspaceRoot(projectScope?.projectId);
  const { activeFilePath } = useEditor();
  const { sidebarCollapsed } = useWorkspaceChrome();
  const { preferences } = useWorkspacePreferences();
  const [activePanel, setActivePanel] = useState<CodeActivityPanel>(readStoredPanel);
  const [terminalOpen, setTerminalOpen] = useState(readStoredTerminalOpen);
  const [terminalPanelMounted, setTerminalPanelMounted] = useState(readStoredTerminalOpen);
  const [terminalFocusSignal, setTerminalFocusSignal] = useState(0);
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(() => readStoredOpenState(CODE_LEFT_SIDEBAR_OPEN_KEY, true));
  const [chatSidebarOpen, setChatSidebarOpen] = useState(() => readStoredOpenState(CODE_CHAT_SIDEBAR_OPEN_KEY, true));
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [explorerRefreshToken, setExplorerRefreshToken] = useState(0);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [pageVisible, setPageVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'));

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    if (!conversationId) return;
    setChatSidebarOpen(true);
    setHarnessConversationId(conversationId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('conversation');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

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
      const applyRoot = async () => {
        const resolved = projectScope ? await linkedProjectRoot.saveWorkspaceRoot(absolutePath) : absolutePath;
        setProjectRoot(resolved);
        setFolderBrowserOpen(false);
        setActivePanel('files');
        setLeftSidebarOpen(true);
        setExplorerRefreshToken((value) => value + 1);
      };
      void applyRoot();
    },
    [linkedProjectRoot, projectScope, setProjectRoot],
  );

  useEffect(() => {
    if (!projectScope?.projectId || !linkedProjectRoot.workspaceRoot) return;
    setProjectRoot(linkedProjectRoot.workspaceRoot);
  }, [linkedProjectRoot.workspaceRoot, projectScope?.projectId, setProjectRoot]);

  const projectFolderLocked = Boolean(projectScope && linkedProjectRoot.workspaceRoot);
  const folderBrowserProps = projectFolderLocked
    ? {
        restrictToRoot: linkedProjectRoot.workspaceRoot,
        title: 'Pasta do projeto',
        description: 'Navegue apenas dentro da pasta vinculada a este projeto.',
        confirmLabel: 'Usar esta pasta',
      }
    : projectScope
      ? {
          title: 'Vincular pasta do projeto',
          description: 'Escolha a pasta local deste projeto.',
          confirmLabel: 'Vincular pasta',
        }
      : {};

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

  const workspaceWatcherInput = useMemo(() => ({ path: projectRoot ?? '', recursive: true }), [projectRoot]);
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
        onSelectFolder={projectFolderLocked ? undefined : () => setFolderBrowserOpen(true)}
        onRefresh={handleRefreshExplorer}
      />
    );

    return (
      <div className="lk-code-root" style={shellStyle}>
        {folderBrowserOpen && (
          <FolderBrowser
            {...folderBrowserProps}
            initialPath={linkedProjectRoot.workspaceRoot || undefined}
            onSelect={handleSelectProject}
            onCancel={() => setFolderBrowserOpen(false)}
          />
        )}
        <WorkspaceSidebar title="Code" icon="CodeM" ariaLabel="Arquivos do Code" width={260} minWidth={220} maxWidth={560} headerAccessory={codeToolbar}>
          <CodeExplorerPanel ariaLabel="Arquivos do Code" embedded>
            <EmptyState
              icon="Folder"
              title={projectScope ? 'Pasta do projeto não vinculada' : 'Nenhum projeto aberto'}
              description={
                projectScope
                  ? 'Vincule a pasta local deste projeto para editar arquivos, usar terminal e chat.'
                  : 'Escolha uma pasta para ativar arquivos, busca, terminal e chat de código.'
              }
              density="inline"
              role="note"
              actions={projectFolderLocked ? undefined : [{ label: projectScope ? 'Vincular pasta' : 'Escolher pasta', onClick: () => setFolderBrowserOpen(true) }]}
            />
          </CodeExplorerPanel>
        </WorkspaceSidebar>
        {!projectScope ? <Landing /> : null}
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
      onSelectFolder={projectFolderLocked ? undefined : () => setFolderBrowserOpen(true)}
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
      <EmptyState
        icon="PanelLeftOpen"
        title="Painel lateral recolhido"
        description="Selecione Arquivos ou Busca na barra superior do Code para reabrir a navegação do projeto."
        density="inline"
        role="note"
      />
    );
  const chatPanel = chatSidebarOpen ? (
    <CodeChatPanel
      dock={preferences.codeChatPlacement}
      onClose={() => setChatSidebarOpen(false)}
      projectScope={projectScope}
      harnessConversationId={harnessConversationId}
    />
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
        style={{ minWidth: 34, minHeight: 34 }}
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
      <style>{`
        @media (max-width: 640px) {
          .lk-code-mobile-toolbar {
            display: flex !important;
          }
        }
      `}</style>
      {folderBrowserOpen && !projectFolderLocked && (
        <FolderBrowser
          {...folderBrowserProps}
          initialPath={linkedProjectRoot.workspaceRoot || projectRoot || undefined}
          onSelect={handleSelectProject}
          onCancel={() => setFolderBrowserOpen(false)}
        />
      )}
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
      <main className="lk-code-main" style={codeMainStyle} aria-label={projectScope ? `Code do projeto ${projectScope.project.name}` : 'Workspace do Code'}>
        {!projectScope && <GlobalWorkspaceNotice surface="code" />}
        {projectScope && (
          <InlineStatus compact role="note" style={{ flexShrink: 0, borderBottom: '1px solid var(--lk-border)' }}>
            Pasta local neste dispositivo; conversas e memórias pertencem ao projeto {projectScope.project.name}.
          </InlineStatus>
        )}
        <h1 className="lk-sr-only">{projectScope ? `Code · ${projectScope.project.name}` : 'Lilka Code'}</h1>
        <div className="lk-code-mobile-toolbar" style={mobileToolbarStyle} role="toolbar" aria-label="Ferramentas rápidas do Code">
          <button
            type="button"
            aria-label="Mostrar arquivos"
            title="Mostrar arquivos"
            aria-pressed={activePanel === 'files' && leftSidebarOpen}
            onClick={() => handlePanelChange('files')}
            style={{
              ...mobileToolbarButtonStyle,
              background: activePanel === 'files' && leftSidebarOpen ? 'var(--lk-bg-2)' : mobileToolbarButtonStyle.background,
              color: activePanel === 'files' && leftSidebarOpen ? 'var(--lk-fg)' : mobileToolbarButtonStyle.color,
            }}
          >
            <Icon name="Folder" size="md" />
          </button>
          <button
            type="button"
            aria-label="Mostrar busca"
            title="Mostrar busca"
            aria-pressed={activePanel === 'search' && leftSidebarOpen}
            onClick={() => handlePanelChange('search')}
            style={{
              ...mobileToolbarButtonStyle,
              background: activePanel === 'search' && leftSidebarOpen ? 'var(--lk-bg-2)' : mobileToolbarButtonStyle.background,
              color: activePanel === 'search' && leftSidebarOpen ? 'var(--lk-fg)' : mobileToolbarButtonStyle.color,
            }}
          >
            <Icon name="Search" size="md" />
          </button>
          {!projectFolderLocked ? (
            <button
              type="button"
              aria-label="Selecionar pasta"
              title="Selecionar pasta"
              onClick={() => setFolderBrowserOpen(true)}
              style={mobileToolbarButtonStyle}
            >
              <Icon name="FolderOpen" size="md" />
            </button>
          ) : null}
          <button type="button" aria-label="Recarregar arquivos" title="Recarregar arquivos" onClick={handleRefreshExplorer} style={mobileToolbarButtonStyle}>
            <Icon name="Refresh" size="md" />
          </button>
          <button
            type="button"
            aria-label={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
            title={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
            aria-pressed={terminalOpen}
            onClick={toggleTerminal}
            style={{
              ...mobileToolbarButtonStyle,
              background: terminalOpen ? 'var(--lk-bg-2)' : mobileToolbarButtonStyle.background,
              color: terminalOpen ? 'var(--lk-fg)' : mobileToolbarButtonStyle.color,
            }}
          >
            <Icon name="Terminal" size="md" />
          </button>
          <button type="button" aria-label="Abrir chat" title="Abrir chat" onClick={() => setChatSidebarOpen(true)} style={mobileToolbarButtonStyle}>
            <Icon name="PanelRightOpen" size="md" />
          </button>
        </div>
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
            <Suspense
              fallback={
                <div style={editorFallbackStyle}>
                  <InlineStatus compact role="status" icon="Refresh">
                    Carregando editor de código.
                  </InlineStatus>
                </div>
              }
            >
              <CodeEditorArea workspaceChange={workspaceChange} />
            </Suspense>
          </div>
          {preferences.codeChatPlacement === 'right' && chatPanel}
          {preferences.codeChatPlacement === 'bottom' && chatPanel}
        </div>
        {projectRoot && terminalPanelMounted && (
          <CodeTerminalPanel open={terminalOpen} dock="bottom" focusSignal={terminalFocusSignal} cwd={terminalCwd} onClose={() => setTerminalOpen(false)} />
        )}
      </main>
    </div>
  );
}

export function CodePage({ projectScope = null }: ProjectScopedPageProps) {
  return (
    <ProjectProvider>
      <EditorProvider>
        <TerminalProvider>
          <CodePageInner projectScope={projectScope} />
        </TerminalProvider>
      </EditorProvider>
    </ProjectProvider>
  );
}
