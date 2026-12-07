import { type CodeWorkspaceChange, EXPLORER_TAB_KEY } from './editor-surface-contract';

export { type CodeWorkspaceChange, EXPLORER_TAB_KEY } from './editor-surface-contract';

import { isCodeEditorShortcutTargetBlocked, resolveEditorShortcutAction, useEditorTabs } from '@client/lilka/features/code/hooks/useEditorTabs';
import { useMonacoEditor } from '@client/lilka/features/code/hooks/useMonacoEditor';
import {
  type CSSProperties,
  type MouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { RenameDialog } from '@/client/lilka/features/chat/components/RenameDialog';
import { createCodeEditorTabIconTargets } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/codeEditorTabIconTargets';
import {
  editorTabAddButtonStyleFor,
  editorTabStyle,
  editorTabsBarDockedStyle,
  editorTabsBarStyle,
  editorTabsScrollStyleFor,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { isFileTab, isTerminalTab, tabKey } from '@/client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { resolveTerminalWorktreePath } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import {
  getScratchDocument,
  getScratchDocumentLabel,
  isScratchDocumentPath,
  scratchSavePath,
  updateScratchDocument,
} from '@/client/lilka/features/code/utils/scratchDocuments';
import { useWorkPanelTabsHost, type WorkPanelTabsDockView, workPanelTabsHostForView } from '@/client/lilka/features/projects/views/workPanelTabsHostContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { filesystemContent } from '../../../documents/filesystemContent';
import { buildDocumentDescriptor, resolveViewerStrategy } from '../../../documents/registry';
import { htmlBrowserStrategy } from '../../../documents/strategies/html/html-browser.strategy';
import { buildWorkspaceAssetUrl } from '../../../documents/useWorkspaceAssetUrl';
import { DocumentViewerHost } from '../DocumentViewerHost/DocumentViewerHost';
import { TerminalView } from '../TerminalView/TerminalView';

const containerStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  background: 'var(--lk-bg)',
};

const MAX_AUTOMATIC_TEXT_BYTES = 10 * 1024 * 1024;

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

function isAiSpecPath(path: string): boolean {
  return path.includes('/.specs/') && /\.(md|mdx)$/i.test(path);
}

function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function tabDisplayName(path: string): string {
  return getScratchDocumentLabel(path) ?? basename(path);
}

type LargeTextFile = { path: string; sizeBytes: number };

interface CodeEditorAreaProps {
  surfaceActive?: boolean;
  workspaceChange?: CodeWorkspaceChange | null;
  auxiliaryTabs?: ReactNode;
  trailingTabs?: ReactNode;
  auxiliaryContent?: ReactNode;
  auxiliaryActive?: boolean;
  onEditorTabActivate?: () => void;
  terminalSelection?: WorkspaceSelection;
  onFileSaved?: (path: string) => void;
  permanentExplorerTab?: boolean;
  hideExplorerTab?: boolean;
  explorerContent?: ReactNode;
  separateTerminalTabs?: boolean;
  onTerminalShortcut?: () => void;
  /** Mount the editor tab strip inside the work side-panel title band for this view. */
  dockTabsInTitleBar?: WorkPanelTabsDockView | null;
}

/**
 * CodeEditorArea — re-skin of tabs + Monaco. Reuses `useEditorTabs`
 * (EditorContext) and `useMonacoEditor` from v0 so Monaco behaviour stays
 * intact; only the shared tab chrome and AI-spec decoration are applied here.
 */
export function CodeEditorArea({
  surfaceActive = true,
  workspaceChange = null,
  auxiliaryTabs,
  trailingTabs,
  auxiliaryContent,
  auxiliaryActive = false,
  onEditorTabActivate,
  terminalSelection,
  onFileSaved,
  permanentExplorerTab = false,
  hideExplorerTab = false,
  explorerContent,
  separateTerminalTabs = false,
  onTerminalShortcut,
  dockTabsInTitleBar = null,
}: CodeEditorAreaProps) {
  const tabsHost = useWorkPanelTabsHost();
  const tabsPortalTarget = dockTabsInTitleBar ? workPanelTabsHostForView(dockTabsInTitleBar, tabsHost) : null;
  const tabsDocked = Boolean(dockTabsInTitleBar && tabsPortalTarget);
  const utils = trpc.useUtils();
  const {
    openTabs,
    activeTabKey,
    openFiles,
    openFile,
    activeFilePath,
    setActiveFile,
    closeFiles,
    markDirty,
    markChangedOnDisk,
    beginWrite,
    openTerminals,
    openTerminal,
    closeTerminal,
    setActiveTab,
    openScratchDocument,
  } = useEditorTabs();
  const { projectRoot, projectId, workspaceBoundaryRoot, isProjectScoped } = useProject();
  const [scratchSave, setScratchSave] = useState<{ path: string; root: string; projectId: string | undefined } | null>(null);
  const [scratchSaving, setScratchSaving] = useState(false);
  const [scratchSaveError, setScratchSaveError] = useState<string | null>(null);
  const currentWorkspaceRef = useRef({ root: projectRoot, projectId });
  currentWorkspaceRef.current = { root: projectRoot, projectId };
  const showChangeDiff = false;
  const resolveFilesystemPath = useCallback((displayPath: string): string => displayPath, []);
  const [forcedTextPaths, setForcedTextPaths] = useState<Set<string>>(() => new Set());
  const [htmlBrowserPaths, setHtmlBrowserPaths] = useState<Set<string>>(() => new Set());
  const [largeTextFile, setLargeTextFile] = useState<LargeTextFile | null>(null);
  const [pendingClose, setPendingClose] = useState<{ paths: string[]; message: string } | null>(null);
  const isMonacoPath = useCallback(
    (path: string) => forcedTextPaths.has(path) || resolveViewerStrategy(buildDocumentDescriptor(path)).loadMode === 'monaco-text',
    [forcedTextPaths],
  );
  const activeDescriptor = useMemo(() => (activeFilePath ? buildDocumentDescriptor(activeFilePath) : null), [activeFilePath]);
  const activeStrategy = useMemo(
    () => (activeDescriptor ? (htmlBrowserPaths.has(activeDescriptor.path) ? htmlBrowserStrategy : resolveViewerStrategy(activeDescriptor)) : null),
    [activeDescriptor, htmlBrowserPaths],
  );
  const activeIsMonaco =
    activeFilePath !== null &&
    !showChangeDiff &&
    (isScratchDocumentPath(activeFilePath) || activeStrategy?.loadMode === 'monaco-text' || forcedTextPaths.has(activeFilePath));
  const activeOpenFile = openFiles.find((file) => file.path === activeFilePath) ?? null;
  const visibleFileTabs = useMemo(() => openTabs.filter(isFileTab), [openTabs]);
  const showTabsBar = dockTabsInTitleBar
    ? !auxiliaryActive && (permanentExplorerTab && !hideExplorerTab ? true : visibleFileTabs.length > 0)
    : hideExplorerTab && permanentExplorerTab
      ? !auxiliaryActive && visibleFileTabs.length > 0
      : !auxiliaryActive || !permanentExplorerTab || hideExplorerTab;
  const showExplorer = permanentExplorerTab && !auxiliaryActive && (activeTabKey === EXPLORER_TAB_KEY || (visibleFileTabs.length === 0 && !activeFilePath));
  const handleOpenAsText = useCallback((path: string) => {
    setHtmlBrowserPaths((current) => {
      if (!current.has(path)) return current;
      const next = new Set(current);
      next.delete(path);
      return next;
    });
    setForcedTextPaths((current) => {
      if (current.has(path)) return current;
      const next = new Set(current);
      next.add(path);
      return next;
    });
  }, []);
  const handleOpenHtmlInBrowser = useCallback(
    (event: Event) => {
      const path = (event as CustomEvent<{ path?: unknown }>).detail?.path;
      if (typeof path !== 'string' || !/\.html?$/i.test(path)) return;
      setForcedTextPaths((current) => {
        if (!current.has(path)) return current;
        const next = new Set(current);
        next.delete(path);
        return next;
      });
      setHtmlBrowserPaths((current) => new Set(current).add(path));
      openFile(path);
    },
    [openFile],
  );

  useEffect(() => {
    window.addEventListener('lilka:code:open-html-browser', handleOpenHtmlInBrowser);
    return () => window.removeEventListener('lilka:code:open-html-browser', handleOpenHtmlInBrowser);
  }, [handleOpenHtmlInBrowser]);
  useEffect(() => {
    if (!permanentExplorerTab || auxiliaryActive) return;
    if (activeTabKey?.startsWith('__terminal__/')) return;
    if (visibleFileTabs.length === 0 && activeTabKey !== EXPLORER_TAB_KEY) {
      setActiveTab(EXPLORER_TAB_KEY);
    }
  }, [activeTabKey, auxiliaryActive, permanentExplorerTab, setActiveTab, visibleFileTabs.length]);

  const processedWorkspaceChangeRef = useRef<CodeWorkspaceChange | null>(null);
  const [observedWorkspaceChange, setObservedWorkspaceChange] = useState(workspaceChange);
  useEffect(() => setObservedWorkspaceChange(workspaceChange), [workspaceChange]);
  // The explorer only watches its root. Watch the visible editor's parent so a
  // nested file refreshes without recursively watching the whole project.
  const activeFileDirectory = activeFilePath?.replace(/[/\\][^/\\]+$/, '') ?? projectRoot;
  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    {
      path: activeFileDirectory,
      recursive: false,
      projectRoot: workspaceBoundaryRoot,
    },
    {
      enabled: Boolean(activeFilePath && activeIsMonaco && !auxiliaryActive && !isScratchDocumentPath(activeFilePath)),
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        if (!Array.isArray(changedPaths)) return;
        const paths = changedPaths.filter((path): path is string => typeof path === 'string');
        setObservedWorkspaceChange((current) => ({
          version: (current?.version ?? 0) + 1,
          changedPaths: paths,
        }));
      },
    },
  );
  const closeAllChordPendingRef = useRef(false);
  const closeAllChordTimerRef = useRef<number | null>(null);
  const fileIconFor = useFileSystemIconResolver('code');
  const tabIconTargets = useMemo<FileSystemIconTarget[]>(() => createCodeEditorTabIconTargets(openFiles, projectRoot), [openFiles, projectRoot]);
  const resolvedTabIcons = useResolvedFileSystemIcons('code', tabIconTargets);

  // Terminal: detect if active tab is a terminal
  const activeTerminalTab = useMemo(() => {
    if (!activeTabKey || !activeTabKey.startsWith('__terminal__/')) return null;
    return openTerminals.find((t) => `__terminal__/${t.id}` === activeTabKey) ?? null;
  }, [activeTabKey, openTerminals]);
  const activeIsTerminal = !separateTerminalTabs && !!activeTerminalTab;

  const handleCloseTerminal = useCallback(
    (e: MouseEvent, id: string, sessionId: string) => {
      e.stopPropagation();
      closeTerminal(id);
      trpcClient.terminalRouter.destroySession.mutate({ sessionId }).catch(() => {
        /* best-effort */
      });
    },
    [closeTerminal],
  );

  const onContentChange = useCallback(
    (path: string, content: string) => {
      updateScratchDocument(path, content);
      markDirty(path, true);
    },
    [markDirty],
  );

  const {
    containerRef,
    openFile: monacoOpen,
    closeFile: monacoClose,
    getContent,
    replaceFileContent,
  } = useMonacoEditor({
    active: surfaceActive,
    onContentChange,
  });

  useEffect(() => {
    if (!surfaceActive || !activeFilePath) return;
    if (!activeIsMonaco) return;
    const file = openFiles.find((f) => f.path === activeFilePath);
    if (!file) return;

    const scratchDocument = getScratchDocument(activeFilePath);
    if (scratchDocument) {
      monacoOpen(activeFilePath, scratchDocument.content, scratchDocument.language);
      return;
    }

    const existing = getContent(activeFilePath);
    if (existing !== null) {
      monacoOpen(activeFilePath, existing, file.language);
      return;
    }

    trpcClient.filesystemRouter.getFileStat
      .query({ path: resolveFilesystemPath(activeFilePath), projectRoot: workspaceBoundaryRoot })
      .then((stat) => {
        const sizeBytes = typeof stat?.size === 'number' ? stat.size : 0;
        if (sizeBytes > MAX_AUTOMATIC_TEXT_BYTES) {
          setLargeTextFile({ path: activeFilePath, sizeBytes });
          return null;
        }
        return trpcClient.filesystemRouter.readFile.query({ path: resolveFilesystemPath(activeFilePath), projectRoot: workspaceBoundaryRoot });
      })
      .then((content) => {
        if (content === null) return;
        setLargeTextFile((current) => (current?.path === activeFilePath ? null : current));
        monacoOpen(activeFilePath, filesystemContent(content), file.language);
      })
      .catch((error) => {
        console.error('Failed to read file:', error);
      });
  }, [surfaceActive, activeFilePath, activeIsMonaco, getContent, monacoOpen, openFiles, resolveFilesystemPath, workspaceBoundaryRoot]);

  useEffect(() => {
    if (!surfaceActive || !observedWorkspaceChange) return;
    if (processedWorkspaceChangeRef.current === observedWorkspaceChange) return;
    processedWorkspaceChangeRef.current = observedWorkspaceChange;
    const changedPaths = new Set(observedWorkspaceChange.changedPaths);
    for (const file of openFiles) {
      // Inactive tabs are labels only. A filesystem change must not turn them
      // into background file reads after Cowork is opened.
      if (file.path !== activeFilePath) continue;
      const filesystemPath = resolveFilesystemPath(file.path);
      if (changedPaths.size > 0 && !changedPaths.has(file.path) && !changedPaths.has(filesystemPath)) continue;
      if (!isMonacoPath(file.path)) continue;
      if (file.isDirty) {
        if (!file.changedOnDisk) markChangedOnDisk(file.path, true);
        continue;
      }
      trpcClient.filesystemRouter.getFileStat
        .query({ path: filesystemPath, projectRoot: workspaceBoundaryRoot })
        .then((stat) => {
          if (typeof stat?.size === 'number' && stat.size > MAX_AUTOMATIC_TEXT_BYTES) {
            setLargeTextFile({ path: file.path, sizeBytes: stat.size });
            return null;
          }
          return trpcClient.filesystemRouter.readFile.query({ path: filesystemPath, projectRoot: workspaceBoundaryRoot });
        })
        .then((content) => {
          if (content === null) return;
          replaceFileContent(file.path, filesystemContent(content), file.language);
          markDirty(file.path, false);
          markChangedOnDisk(file.path, false);
        })
        .catch(() => {
          markChangedOnDisk(file.path, true);
        });
    }
  }, [
    surfaceActive,
    activeFilePath,
    isMonacoPath,
    markChangedOnDisk,
    markDirty,
    openFiles,
    replaceFileContent,
    resolveFilesystemPath,
    workspaceBoundaryRoot,
    observedWorkspaceChange,
  ]);

  const handleReloadFromDisk = useCallback(
    (e: MouseEvent, path: string, language: string) => {
      e.stopPropagation();
      const filesystemPath = resolveFilesystemPath(path);
      trpcClient.filesystemRouter.getFileStat
        .query({ path: filesystemPath, projectRoot: workspaceBoundaryRoot })
        .then((stat) => {
          if (typeof stat?.size === 'number' && stat.size > MAX_AUTOMATIC_TEXT_BYTES) {
            setLargeTextFile({ path, sizeBytes: stat.size });
            return null;
          }
          return trpcClient.filesystemRouter.readFile.query({ path: filesystemPath, projectRoot: workspaceBoundaryRoot });
        })
        .then((content) => {
          if (content === null) return;
          replaceFileContent(path, filesystemContent(content), language);
          markDirty(path, false);
          markChangedOnDisk(path, false);
        })
        .catch((error) => {
          console.error('Failed to reload file from disk:', error);
        });
    },
    [markChangedOnDisk, markDirty, replaceFileContent, resolveFilesystemPath, workspaceBoundaryRoot],
  );

  const closeEditorFiles = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      for (const path of paths) monacoClose(path);
      closeFiles(paths);
      if (permanentExplorerTab && openFiles.filter((file) => !paths.includes(file.path)).length === 0) {
        setActiveTab(EXPLORER_TAB_KEY);
      }
    },
    [closeFiles, monacoClose, openFiles, permanentExplorerTab, setActiveTab],
  );

  const handleSaveActiveFile = useCallback(async () => {
    if (!activeFilePath) return;
    const activeFile = openFiles.find((file) => file.path === activeFilePath);
    const content = getContent(activeFilePath);
    if (!activeFile || content === null) return;

    if (isScratchDocumentPath(activeFile.path)) {
      setScratchSaveError(null);
      setScratchSave({ path: activeFile.path, root: projectRoot, projectId });
      return;
    }
    const endWrite = beginWrite();
    try {
      await trpcClient.filesystemRouter.writeFile.mutate({
        path: resolveFilesystemPath(activeFile.path),
        content,
        projectRoot: workspaceBoundaryRoot,
      });
      markDirty(activeFile.path, false);
      markChangedOnDisk(activeFile.path, false);
      void utils.gitStatusRouter.queryGitStatus.invalidate();
      void utils.gitStatusRouter.queryWorkspaceGitStatus.invalidate();
      window.dispatchEvent(new Event('lilka:code:refresh-git'));
      onFileSaved?.(activeFile.path);
    } catch (error) {
      console.warn(`[code] failed to save ${activeFile.path}: ${error instanceof Error ? error.message : String(error)}`);
      window.alert(uiText('code.could.not.save.9dc040', { value0: basename(activeFile.path) }));
    } finally {
      endWrite();
    }
  }, [
    activeFilePath,
    projectRoot,
    projectId,
    beginWrite,
    getContent,
    markChangedOnDisk,
    markDirty,
    openFiles,
    onFileSaved,
    resolveFilesystemPath,
    utils.gitStatusRouter.queryGitStatus,
    utils.gitStatusRouter.queryWorkspaceGitStatus,
    workspaceBoundaryRoot,
  ]);

  const handleClosePaths = useCallback(
    (paths: string[]) => {
      const dirtyFiles = openFiles.filter((file) => paths.includes(file.path) && file.isDirty);
      if (dirtyFiles.length === 0) {
        closeEditorFiles(paths);
        return;
      }
      setPendingClose({
        paths,
        message:
          dirtyFiles.length === 1
            ? uiText('code.close.without.saving.210aba', { value0: basename(dirtyFiles[0].path) })
            : uiText('code.close.tabs.with.unsaved.changes.92e7a9', { value0: dirtyFiles.length }),
      });
    },
    [closeEditorFiles, openFiles],
  );

  const resetCloseAllChord = useCallback(() => {
    closeAllChordPendingRef.current = false;
    if (closeAllChordTimerRef.current !== null) {
      window.clearTimeout(closeAllChordTimerRef.current);
      closeAllChordTimerRef.current = null;
    }
  }, []);

  const primeCloseAllChord = useCallback(() => {
    resetCloseAllChord();
    closeAllChordPendingRef.current = true;
    closeAllChordTimerRef.current = window.setTimeout(resetCloseAllChord, 1500);
  }, [resetCloseAllChord]);

  useEffect(() => {
    return () => resetCloseAllChord();
  }, [resetCloseAllChord]);

  const terminalShortcutCounterRef = useRef(0);

  const handleOpenTerminalShortcut = useCallback(
    async (forceNew: boolean) => {
      if (!projectRoot || !projectId) return;
      if (separateTerminalTabs) {
        onTerminalShortcut?.();
        return;
      }
      // If not forcing new and there's an existing terminal, focus it
      if (!forceNew && openTerminals.length > 0) {
        const lastTerminal = openTerminals[openTerminals.length - 1];
        onEditorTabActivate?.();
        setActiveTab(`__terminal__/${lastTerminal.id}`);
        return;
      }
      // Create new terminal
      try {
        const worktreePath =
          terminalSelection?.members[0]?.worktreePath ??
          resolveTerminalWorktreePath({
            projectRoot,
            projectFolderPath: workspaceBoundaryRoot ?? projectRoot,
            preferredWorktreePath: projectRoot,
          });
        if (!worktreePath) return;
        const session = await trpcClient.terminalRouter.createSession.mutate({
          cols: 80,
          rows: 24,
          projectId,
          worktreePath,
        });
        terminalShortcutCounterRef.current += 1;
        onEditorTabActivate?.();
        openTerminal(session.id, `Terminal ${terminalShortcutCounterRef.current}`);
      } catch {
        /* ignore */
      }
    },
    [
      onEditorTabActivate,
      onTerminalShortcut,
      openTerminals,
      openTerminal,
      projectId,
      projectRoot,
      separateTerminalTabs,
      setActiveTab,
      terminalSelection,
      workspaceBoundaryRoot,
    ],
  );

  useEffect(() => {
    const handleEditorShortcut = (event: globalThis.KeyboardEvent) => {
      if (isCodeEditorShortcutTargetBlocked(event.target)) {
        resetCloseAllChord();
        return;
      }

      const action = resolveEditorShortcutAction(event, {
        closeAllChordPending: closeAllChordPendingRef.current,
        hasActiveTab: !auxiliaryActive && !!activeFilePath,
        hasOpenTabs: !auxiliaryActive && openTabs.length > 0,
        isMac: isMacPlatform(),
      });

      if (!action) {
        if (closeAllChordPendingRef.current && (event.ctrlKey || event.metaKey)) resetCloseAllChord();
        return;
      }

      // Non-Monaco viewers (e.g. the Markdown editor) own their save shortcut.
      if (action === 'saveActiveFile' && activeFilePath && !isMonacoPath(activeFilePath)) {
        resetCloseAllChord();
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();

      if (action !== 'primeCloseAllTabsChord') resetCloseAllChord();

      if (action === 'openTerminal') {
        void handleOpenTerminalShortcut(event.shiftKey);
        return;
      }

      if (action === 'saveActiveFile') {
        void handleSaveActiveFile();
        return;
      }

      if (action === 'closeActiveTab') {
        const pathToClose = activeFilePath ?? openFiles[0]?.path;
        if (pathToClose) handleClosePaths([pathToClose]);
        return;
      }

      if (action === 'primeCloseAllTabsChord') {
        primeCloseAllChord();
        return;
      }

      handleClosePaths(openFiles.map((file) => file.path));
    };

    window.addEventListener('keydown', handleEditorShortcut, true);
    return () => window.removeEventListener('keydown', handleEditorShortcut, true);
  }, [
    activeFilePath,
    auxiliaryActive,
    handleClosePaths,
    handleOpenTerminalShortcut,
    handleSaveActiveFile,
    isMonacoPath,
    openFiles,
    openTabs,
    primeCloseAllChord,
    resetCloseAllChord,
  ]);

  const handleCloseTab = useCallback(
    (e: MouseEvent, path: string) => {
      e.stopPropagation();
      handleClosePaths([path]);
    },
    [handleClosePaths],
  );

  const handleTabMiddleClick = useCallback(
    (e: MouseEvent, path: string) => {
      if (e.button === 1) {
        e.preventDefault();
        e.stopPropagation();
        handleClosePaths([path]);
      }
    },
    [handleClosePaths],
  );

  const handleTabKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>, path: string) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onEditorTabActivate?.();
        setActiveFile(path);
      }
    },
    [onEditorTabActivate, setActiveFile],
  );

  const handleExplorerTabActivate = useCallback(() => {
    onEditorTabActivate?.();
    setActiveTab(EXPLORER_TAB_KEY);
  }, [onEditorTabActivate, setActiveTab]);

  const renderedTabs = separateTerminalTabs ? visibleFileTabs : openTabs;
  const tabsBarSurfaceStyle = tabsDocked ? editorTabsBarDockedStyle : editorTabsBarStyle;

  const tabsBar = showTabsBar ? (
    <div
      className={`lk-code-editor-tabs${tabsDocked ? ' lk-code-editor-tabs--docked' : ''}`}
      style={tabsBarSurfaceStyle}
      role="tablist"
      aria-label="Open files"
    >
      {auxiliaryTabs}
      {permanentExplorerTab && !hideExplorerTab ? (
        <div
          role="tab"
          aria-selected={showExplorer}
          tabIndex={0}
          title={uiText('components.files.be74c5')}
          className="lk-browser-tab lk-browser-tab--pinned"
          onClick={handleExplorerTabActivate}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleExplorerTabActivate();
            }
          }}
          style={{
            ...editorTabStyle(showExplorer, false, tabsDocked),
            justifyContent: 'center',
            flex: '0 0 38px',
            width: 38,
            minWidth: 38,
            maxWidth: 38,
            padding: 0,
            marginRight: 2,
            marginBottom: showExplorer ? -1 : 0,
          }}
        >
          <Icon name="Folder" size="sm" style={{ width: 13, height: 13, flexShrink: 0, color: showExplorer ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
        </div>
      ) : null}
      <div className="lk-code-editor-tabs__scroll" style={editorTabsScrollStyleFor(tabsDocked)}>
        {renderedTabs.map((tab) => {
          const key = tabKey(tab);
          const tabActive = (!auxiliaryActive || hideExplorerTab) && key === activeTabKey;

          if (isTerminalTab(tab)) {
            return (
              <div
                key={key}
                role="tab"
                aria-selected={tabActive}
                tabIndex={0}
                title={tab.label}
                className="lk-browser-tab"
                onClick={() => {
                  onEditorTabActivate?.();
                  setActiveTab(key);
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCloseTerminal(e, tab.id, tab.sessionId);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onEditorTabActivate?.();
                    setActiveTab(key);
                  }
                }}
                style={editorTabStyle(tabActive, true, tabsDocked)}
              >
                <Icon name="Terminal" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: tabActive ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tab.label}</span>
                <button
                  type="button"
                  aria-label={`Close ${tab.label}`}
                  onClick={(e) => handleCloseTerminal(e, tab.id, tab.sessionId)}
                  style={{
                    marginLeft: 2,
                    display: 'grid',
                    placeItems: 'center',
                    width: 14,
                    height: 14,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--lk-fg-4)',
                    cursor: 'pointer',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
                </button>
              </div>
            );
          }

          // File tab
          const ai = isAiSpecPath(tab.path);
          const relativePath = projectRoot ? tab.path.replace(`${projectRoot}/`, '') : tab.path;
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={tabActive}
              tabIndex={0}
              title={relativePath}
              className="lk-browser-tab"
              onClick={() => {
                onEditorTabActivate?.();
                setActiveFile(tab.path);
              }}
              onAuxClick={(e) => handleTabMiddleClick(e, tab.path)}
              onKeyDown={(e) => handleTabKeyDown(e, tab.path)}
              style={editorTabStyle(tabActive, true, tabsDocked)}
            >
              <FileSystemIconGlyph
                icon={fileIconFor(basename(tab.path), false, false)}
                resolvedIcon={resolvedTabIcons.get(tab.path)}
                isDirectory={false}
                color={ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)'}
              />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tabDisplayName(tab.path)}</span>
              {tab.isDirty && <span style={{ width: 6, height: 6, borderRadius: 999, background: 'var(--lk-fg-3)', flexShrink: 0 }} />}
              {tab.changedOnDisk && !isScratchDocumentPath(tab.path) && (
                <button
                  type="button"
                  aria-label={`Reload ${tabDisplayName(tab.path)} from disk`}
                  title={uiText('components.reload.from.disk.753dc0')}
                  onClick={(e) => handleReloadFromDisk(e, tab.path, tab.language)}
                  style={{
                    display: 'grid',
                    placeItems: 'center',
                    width: 14,
                    height: 14,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--lk-run)',
                    cursor: 'pointer',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  <Icon name="Refresh" size="sm" style={{ width: 10, height: 10 }} />
                </button>
              )}
              {ai && <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 10, height: 10, flexShrink: 0 }} />}
              <button
                type="button"
                className="lk-browser-tab__close"
                aria-label={`Close ${tabDisplayName(tab.path)}`}
                onClick={(e) => handleCloseTab(e, tab.path)}
                style={{
                  marginLeft: 2,
                  display: 'grid',
                  placeItems: 'center',
                  width: 16,
                  height: 16,
                  border: 0,
                  background: 'transparent',
                  color: 'var(--lk-fg-4)',
                  cursor: 'pointer',
                  borderRadius: 4,
                  flexShrink: 0,
                }}
              >
                <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
              </button>
            </div>
          );
        })}
        {trailingTabs}
        <button
          type="button"
          className="lk-browser-tab__add"
          aria-label={uiText('code.new.file.cf9b44')}
          title={uiText('code.new.file.cf9b44')}
          onClick={() => openScratchDocument(uiText('chat.untitled.224273'), '', 'plaintext')}
          style={editorTabAddButtonStyleFor(tabsDocked)}
        >
          <Icon name="Plus" size="sm" style={{ width: 14, height: 14 }} />
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className="lk-code-editor-area" style={containerStyle} data-work-surface={auxiliaryActive ? undefined : 'files'}>
      {tabsBar && !tabsDocked ? tabsBar : null}
      {tabsBar && tabsDocked && tabsPortalTarget ? createPortal(tabsBar, tabsPortalTarget) : null}
      <div style={{ flex: 1, display: auxiliaryActive ? 'none' : 'flex', minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        {explorerContent ? (
          <div style={{ position: 'absolute', inset: 0, display: showExplorer ? 'flex' : 'none', minHeight: 0 }}>{explorerContent}</div>
        ) : null}
        <div
          ref={containerRef}
          style={{
            flex: 1,
            minHeight: 0,
            display: activeIsTerminal || showExplorer || !activeFilePath || !activeIsMonaco || showChangeDiff ? 'none' : undefined,
          }}
        />
        {activeFilePath && !activeIsTerminal && !showExplorer && !activeIsMonaco && !showChangeDiff && activeStrategy && activeDescriptor && (
          <DocumentViewerHost
            key={`${activeFilePath}:${resolveFilesystemPath(activeFilePath)}`}
            path={resolveFilesystemPath(activeFilePath)}
            descriptor={activeDescriptor}
            strategy={activeStrategy}
            boundaryRoot={workspaceBoundaryRoot}
            isDirty={activeOpenFile?.isDirty ?? false}
            onDirtyChange={(dirty) => markDirty(activeFilePath, dirty)}
            onOpenAsText={() => handleOpenAsText(activeFilePath)}
            onSaved={onFileSaved}
          />
        )}
        {!separateTerminalTabs
          ? openTerminals.map((term) => <TerminalView key={term.id} sessionId={term.sessionId} active={activeTerminalTab?.id === term.id} />)
          : null}
        {largeTextFile?.path === activeFilePath && (
          <div
            role="status"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 24,
              textAlign: 'center',
              background: 'var(--lk-bg)',
              color: 'var(--lk-fg-2)',
            }}
          >
            <Icon name="HardDrive" size="lg" style={{ color: 'var(--lk-run)' }} />
            <strong style={{ color: 'var(--lk-fg)' }}>{uiText('code.file.too.large.for.the.editor.f7bbf3')}</strong>
            <span style={{ maxWidth: 420, fontSize: 12.5, lineHeight: 1.45 }}>
              {basename(largeTextFile.path)} {uiText('components.has.8ac2bd')} {(largeTextFile.sizeBytes / (1024 * 1024)).toFixed(1)}{' '}
              {uiText('code.mb.the.content.was.not.read.to.avoid.freezing.8c0262')}
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => window.open(buildWorkspaceAssetUrl(largeTextFile.path, workspaceBoundaryRoot, { download: true }), '_blank')}
              >
                <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => handleClosePaths([largeTextFile.path])}>
                <Icon name="X" size="sm" /> {uiText('code.close.tab.28d136')}
              </Button>
            </div>
          </div>
        )}
        {!permanentExplorerTab && (openTabs.length === 0 || !activeTabKey) && !showChangeDiff && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 24,
              textAlign: 'center',
              fontSize: 12.5,
              color: 'var(--lk-fg-3)',
            }}
          >
            <Icon name="CodeM" size="lg" style={{ color: 'var(--lk-accent)' }} />
            <span style={{ color: 'var(--lk-fg)', fontSize: 15, fontWeight: 600 }}>{uiText('code.no.file.open.9e9ccf')}</span>
            <span style={{ maxWidth: 360, lineHeight: 1.5 }}>
              {isProjectScoped
                ? uiText('code.select.a.file.in.the.explorer.on.the.left.481515')
                : uiText('code.open.a.file.in.the.code.panel.use.search.57f7cf')}
            </span>
          </div>
        )}
      </div>
      <RenameDialog
        isOpen={Boolean(scratchSave)}
        initialValue=""
        isPending={scratchSaving}
        errorMessage={scratchSaveError}
        title={uiText('code.save.scratch.title')}
        description={uiText('code.save.scratch.help')}
        inputLabel={uiText('code.file.name.ddccf2')}
        cancelLabel={uiText('components.cancel.c111e0')}
        confirmLabel={uiText('chat.save.93bf2d')}
        onCancel={() => {
          if (!scratchSaving) setScratchSave(null);
        }}
        onConfirm={async (name) => {
          if (!scratchSave || scratchSaving) return;
          setScratchSaving(true);
          const endWrite = beginWrite();
          try {
            const current = currentWorkspaceRef.current;
            if (current.root !== scratchSave.root || current.projectId !== scratchSave.projectId)
              throw new Error(uiText('code.save.scratch.workspace.changed'));
            const content = getContent(scratchSave.path) ?? getScratchDocument(scratchSave.path)?.content;
            if (content === undefined) throw new Error(uiText('code.save.scratch.unavailable'));
            const path = scratchSavePath(scratchSave.root, name);
            await trpcClient.filesystemRouter.writeFile.mutate({ path, content, projectRoot: workspaceBoundaryRoot, createOnly: true });
            // The user may switch workspaces while the authorized write is in flight.
            if (currentWorkspaceRef.current.root === scratchSave.root && currentWorkspaceRef.current.projectId === scratchSave.projectId) {
              const language = getScratchDocument(scratchSave.path)?.language ?? 'plaintext';
              // closeFiles uses the rendered tab snapshot. Close before queuing the
              // new tab so it cannot overwrite the pending openFile state update.
              const latest = getContent(scratchSave.path) ?? getScratchDocument(scratchSave.path)?.content;
              if (latest === content) {
                monacoClose(scratchSave.path);
                closeFiles([scratchSave.path]);
              }
              openFile(path);
              replaceFileContent(path, content, language);
              markDirty(path, false);
              setActiveFile(path);
              onFileSaved?.(path);
              window.dispatchEvent(new Event('lilka:code:refresh-git'));
            }
            setScratchSave(null);
          } catch (error) {
            setScratchSaveError(error instanceof Error ? error.message : uiText('code.save.scratch.unavailable'));
          } finally {
            endWrite();
            setScratchSaving(false);
          }
        }}
      />
      <ConfirmDialog
        isOpen={Boolean(pendingClose)}
        title={uiText('code.close.tab.28d136')}
        message={pendingClose?.message ?? ''}
        confirmLabel={uiText('components.discard.63a77c')}
        onCancel={() => setPendingClose(null)}
        onConfirm={() => {
          const paths = pendingClose?.paths;
          setPendingClose(null);
          if (paths) closeEditorFiles(paths);
        }}
      />
      {auxiliaryActive ? <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex' }}>{auxiliaryContent}</div> : null}
    </div>
  );
}
