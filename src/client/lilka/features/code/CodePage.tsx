import { CoworkScratchListener } from '@client/lilka/features/code/components/CoworkScratchListener';
import { FolderBrowser } from '@client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import { EditorProvider } from '@client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, type FormEvent, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/atoms/Icon';
import { GlobalWorkspaceNotice } from '../../components/molecules/GlobalWorkspaceNotice';
import { EmptyState } from '../../components/ui/empty-state';
import { InlineStatus } from '../../components/ui/inline-status';
import { useWorkspaceChrome } from '../../contexts/WorkspaceChromeContext';
import { useWorkspacePreferences } from '../../contexts/WorkspacePreferencesContext';
import { trpc, trpcClient } from '../../service';
import type { ProjectScopedPageProps } from '../projects/types';
import { CodeSidebarFooter } from './components/molecules/CodeSidebarFooter';
import { CodeChatPanel } from './components/organisms/CodeChatPanel';
import type { CodeWorkspaceChange } from './components/organisms/CodeEditorArea/CodeEditorArea';
import { CodeExplorer } from './components/organisms/CodeExplorer';
import { CodeExplorerPanel } from './components/organisms/CodeExplorerPanel';
import { CodeWorkspaceSidebar } from './components/organisms/CodeWorkspaceSidebar';
import { EditorTerminalSessionLifetimeOwner } from './components/TerminalSessionLifetimeOwner';

const CodeEditorArea = lazy(() => import('./components/organisms/CodeEditorArea/CodeEditorArea.js').then((module) => ({ default: module.CodeEditorArea })));

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  minHeight: 0,
  backgroundColor: 'var(--lk-bg-2)',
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

const codeSidebarShellStyle: CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  height: '100%',
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  overflow: 'hidden',
  transition: 'width 0.2s ease, opacity 0.2s ease',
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

function Landing({ onSelect, projectScope = null }: { onSelect?: (path: string) => void; projectScope?: ProjectScopedPageProps['projectScope'] }) {
  const { setProjectRoot } = useProject();
  const [showBrowser, setShowBrowser] = useState(false);
  const [manualPath, setManualPath] = useState('');

  const handleSelect = useCallback(
    (absolutePath: string) => {
      if (onSelect) {
        onSelect(absolutePath);
      } else {
        setProjectRoot(absolutePath);
      }
      setShowBrowser(false);
    },
    [onSelect, setProjectRoot],
  );

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const nextPath = manualPath.trim();
      if (!nextPath) return;
      if (onSelect) {
        onSelect(nextPath);
      } else {
        setProjectRoot(nextPath);
      }
    },
    [manualPath, onSelect, setProjectRoot],
  );

  return (
    <main style={landingStyle} aria-label="Abrir pasta no Code">
      <h1 className="lk-sr-only">Lilka Code</h1>
      {showBrowser && <FolderBrowser onSelect={handleSelect} onCancel={() => setShowBrowser(false)} />}

      <EmptyState
        icon="CodeM"
        title={projectScope ? `Cowork · ${projectScope.project.name}` : 'Lilka Code'}
        description={
          projectScope
            ? 'Este projeto ainda não tem uma pasta local vinculada. Escolha a pasta do repositório para abrir arquivos e conversar com agentes no mesmo workspace.'
            : 'Abra um projeto para editar arquivos e conversar com agentes no mesmo workspace.'
        }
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

export interface CodePageProps extends ProjectScopedPageProps {
  /** Optional project-only panel rendered before the editor, used by Cowork. */
  coworkPanel?: ReactNode;
  /** Keeps the project file boundary but places the tree after the editor. */
  filesPlacement?: 'left' | 'right';
  /** Replaces the project explorer while an auxiliary right-side panel is active. */
  workspaceSidebarContent?: ReactNode;
  /** Compact control rendered above the project explorer. */
  workspaceSidebarHeader?: ReactNode;
}

export function CodePageProviders({ projectScope = null, children }: Pick<CodePageProps, 'projectScope'> & { children: ReactNode }) {
  const workspace = trpc.worktreeRouter.listProjectWorktrees.useQuery(
    { projectId: projectScope?.projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(projectScope?.projectId), staleTime: 1_000 },
  );
  const configuredRoot = projectScope ? workspace.data?.workspacePath || projectScope.project.localFolderPath || '' : undefined;
  const workspaceBoundaryRoot = projectScope && configuredRoot ? configuredRoot : undefined;
  const editorWorkspaceId = projectScope ? `${projectScope.projectId}:${configuredRoot}` : undefined;
  return (
    <ProjectProvider overrideProjectRoot={configuredRoot} workspaceBoundaryRoot={workspaceBoundaryRoot} projectScopeId={projectScope?.projectId}>
      <EditorProvider key={editorWorkspaceId ?? 'global-code-editor'} projectId={editorWorkspaceId}>
        <CoworkScratchListener projectId={projectScope?.projectId} />
        <EditorTerminalSessionLifetimeOwner />
        {children}
      </EditorProvider>
    </ProjectProvider>
  );
}

export function CodePageContent({ projectScope = null, coworkPanel, filesPlacement = 'left', workspaceSidebarContent, workspaceSidebarHeader }: CodePageProps) {
  return (
    <CodePageInner
      projectScope={projectScope}
      coworkPanel={coworkPanel}
      filesPlacement={filesPlacement}
      workspaceSidebarContent={workspaceSidebarContent}
      workspaceSidebarHeader={workspaceSidebarHeader}
    />
  );
}

function CodePageInner({ projectScope = null, coworkPanel, filesPlacement = 'left', workspaceSidebarContent, workspaceSidebarHeader }: CodePageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [harnessConversationId, setHarnessConversationId] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const { projectRoot, configuredProjectRoot, projectRootStatus, projectRootError, setProjectRoot, workspaceBoundaryRoot } = useProject();
  // Inside a project, only allow browsing the filesystem to bind the project
  // folder for the first time. Once bound, the workspace stays confined to it.
  const canBrowseFolder = !projectScope || !configuredProjectRoot;
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarHidden, setCodeSidebarTab, coworkChatHidden, setCoworkChatHidden } = useWorkspaceChrome();
  const { preferences } = useWorkspacePreferences();
  const [aiComposeRequest, setAiComposeRequest] = useState<{ prompt?: string; attachmentPath?: string; nonce: number } | null>(null);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const [explorerRefreshToken, setExplorerRefreshToken] = useState(0);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [pageVisible, setPageVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState === 'visible'));

  useEffect(() => {
    if (!projectRoot && codeSidebarHidden) setCodeSidebarHidden(false);
  }, [codeSidebarHidden, projectRoot, setCodeSidebarHidden]);

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    if (!conversationId) return;
    setCoworkChatHidden(false);
    setHarnessConversationId(conversationId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('conversation');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setCoworkChatHidden, setSearchParams]);

  const handleSelectProject = useCallback(
    (absolutePath: string) => {
      if (projectScope) {
        trpcClient.projectRouter.updateProject.mutate({ id: projectScope.projectId, localFolderPath: absolutePath }).then(() => {
          void utils.projectRouter.queryProjects.invalidate();
          void utils.projectRouter.queryProjectById.invalidate({ id: projectScope.projectId });
        });
      } else {
        setProjectRoot(absolutePath);
      }
      setFolderBrowserOpen(false);
      setCodeSidebarHidden(false);
      setExplorerRefreshToken((value) => value + 1);
    },
    [projectScope, setCodeSidebarHidden, setProjectRoot, utils.projectRouter.queryProjects, utils.projectRouter.queryProjectById],
  );

  useEffect(() => {
    const handleVisibilityChange = () => {
      setPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    const handleCompose = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; attachmentPath?: string }>).detail ?? {};
      setCoworkChatHidden(false);
      setAiComposeRequest({ prompt: detail.prompt, attachmentPath: detail.attachmentPath, nonce: Date.now() });
    };
    window.addEventListener('lilka:ai:compose', handleCompose);
    return () => window.removeEventListener('lilka:ai:compose', handleCompose);
  }, [setCoworkChatHidden]);

  const workspaceWatcherInput = useMemo(
    // The explorer loads nested directories only after expansion. Matching the
    // watcher to that boundary avoids registering a whole-home recursive watch
    // merely by opening Cowork; explicit refresh still remains available.
    () => ({ path: projectRoot, recursive: false, projectRoot: workspaceBoundaryRoot }),
    [projectRoot, workspaceBoundaryRoot],
  );
  const workspaceWatcherEnabled = !!projectRoot && pageVisible && !codeSidebarHidden && codeSidebarTab === 'files' && projectRootStatus === 'ready';

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(workspaceWatcherInput, {
    enabled: workspaceWatcherEnabled,
    onData: (event: unknown) => {
      // `changedPaths` carries the real paths touched by this FS event batch (empty means
      // "unknown, refresh everything"). Consumers (explorer tree, open editors) use it to do a
      // surgical refresh instead of relisting every expanded folder and rereading every open file.
      const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
      const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
      setWorkspaceChange((current) => ({ version: (current?.version ?? 0) + 1, changedPaths: paths }));
    },
    onError: (err) => {
      console.warn(`[code] workspace watch failed: ${err.message}`);
    },
  });

  if (projectRootStatus === 'loading' || projectRootStatus === 'idle') {
    return (
      <div className="lk-code-root" style={{ ...shellStyle, alignItems: 'center', justifyContent: 'center' }}>
        <InlineStatus icon="Refresh" role="status">
          {projectScope ? 'Validando pasta do projeto.' : 'Validando pasta do workspace.'}
        </InlineStatus>
      </div>
    );
  }

  if (projectRootStatus === 'error') {
    return (
      <div className="lk-code-root" style={shellStyle}>
        <EmptyState
          icon="Folder"
          title="Pasta do projeto indisponível"
          description={
            projectRootError ?? `Não foi possível abrir ${configuredProjectRoot || 'a pasta configurada'}. Verifique o caminho nas configurações do projeto.`
          }
          density="fill"
          tone="error"
          role="alert"
          actions={
            projectScope
              ? [
                  {
                    label: 'Abrir configurações',
                    variant: 'primary',
                    onClick: () => {
                      window.location.assign(`/projects/${projectScope.projectId}/settings`);
                    },
                  },
                ]
              : undefined
          }
        />
      </div>
    );
  }

  if (!configuredProjectRoot || projectRootStatus === 'unconfigured') {
    return (
      <div className="lk-code-root" style={shellStyle}>
        {folderBrowserOpen && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
        <Landing onSelect={handleSelectProject} projectScope={projectScope} />
      </div>
    );
  }

  const chatBottom = preferences.codeChatPlacement === 'bottom';
  const explorerWidth = 260;
  const chatPanel =
    coworkPanel || coworkChatHidden ? null : (
      <CodeChatPanel
        dock={preferences.codeChatPlacement}
        projectScope={projectScope}
        harnessConversationId={harnessConversationId}
        composeRequest={aiComposeRequest}
        onComposeHandled={() => setAiComposeRequest(null)}
      />
    );

  const fileExplorer = projectScope ? (
    <CodeWorkspaceSidebar
      filesPlacement={filesPlacement}
      refreshToken={explorerRefreshToken}
      workspaceVersion={workspaceChange?.version ?? 0}
      changedPaths={workspaceChange?.changedPaths}
      content={workspaceSidebarContent}
      header={workspaceSidebarHeader}
      ariaLabel={workspaceSidebarContent ? 'Alterações do projeto' : 'Arquivos do projeto'}
    />
  ) : (
    <div
      className="lk-code-sidebar"
      style={{
        ...codeSidebarShellStyle,
        width: explorerWidth,
        display: codeSidebarHidden ? 'none' : 'flex',
        borderRight: filesPlacement === 'left' ? '1px solid var(--lk-border)' : 0,
        borderLeft: filesPlacement === 'right' ? '1px solid var(--lk-border)' : 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', padding: '6px 8px', borderBottom: '1px solid var(--lk-border)', flexShrink: 0 }}>
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm lk-icon"
          aria-label="Ocultar explorador de arquivos"
          onClick={() => setCodeSidebarHidden(true)}
          style={{ width: 32, height: 32 }}
        >
          <Icon name="Menu" size="sm" />
        </button>
      </div>
      <CodeExplorerPanel ariaLabel="Arquivos do Code" embedded>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <CodeExplorer refreshToken={explorerRefreshToken} workspaceVersion={workspaceChange?.version ?? 0} changedPaths={workspaceChange?.changedPaths} />
          <CodeSidebarFooter />
        </div>
      </CodeExplorerPanel>
    </div>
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
      {folderBrowserOpen && canBrowseFolder && <FolderBrowser onSelect={handleSelectProject} onCancel={() => setFolderBrowserOpen(false)} />}
      {filesPlacement === 'left' && fileExplorer}
      {!coworkChatHidden && coworkPanel}
      <main className="lk-code-main" style={codeMainStyle} aria-label={projectScope ? `Code do projeto ${projectScope.project.name}` : 'Workspace do Code'}>
        {!projectScope && <GlobalWorkspaceNotice surface="code" />}
        <h1 className="lk-sr-only">{projectScope ? `Code · ${projectScope.project.name}` : 'Lilka Code'}</h1>
        <div className="lk-code-mobile-toolbar" style={mobileToolbarStyle} role="toolbar" aria-label="Ferramentas rápidas do Code">
          <button
            type="button"
            aria-label={codeSidebarHidden ? 'Mostrar arquivos' : 'Ocultar arquivos'}
            title={codeSidebarHidden ? 'Mostrar arquivos' : 'Ocultar arquivos'}
            aria-pressed={!codeSidebarHidden}
            onClick={() => {
              if (codeSidebarHidden) setCodeSidebarTab('files');
              setCodeSidebarHidden(!codeSidebarHidden);
            }}
            style={{
              ...mobileToolbarButtonStyle,
              background: !codeSidebarHidden ? 'var(--lk-bg-2)' : mobileToolbarButtonStyle.background,
              color: !codeSidebarHidden ? 'var(--lk-fg)' : mobileToolbarButtonStyle.color,
            }}
          >
            <Icon name="Menu" size="md" />
          </button>
          <button type="button" aria-label="Abrir chat" title="Abrir chat" onClick={() => setCoworkChatHidden(false)} style={mobileToolbarButtonStyle}>
            <Icon name="PanelRightOpen" size="md" />
          </button>
        </div>
        <div
          className="lk-code-content"
          style={{
            ...codeContentStyle,
            flexDirection: chatBottom ? 'column' : 'row',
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
      </main>
      {filesPlacement === 'right' && fileExplorer}
    </div>
  );
}

export function CodePage({ projectScope = null, coworkPanel, filesPlacement = 'left', workspaceSidebarContent }: CodePageProps) {
  return (
    <CodePageProviders projectScope={projectScope}>
      <CodePageContent
        projectScope={projectScope}
        coworkPanel={coworkPanel}
        filesPlacement={filesPlacement}
        workspaceSidebarContent={workspaceSidebarContent}
      />
    </CodePageProviders>
  );
}
