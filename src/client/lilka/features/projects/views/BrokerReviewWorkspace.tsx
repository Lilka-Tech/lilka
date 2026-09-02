import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { CodeEditorArea, type CodeWorkspaceChange } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/worktrees/domain/file-change.types';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import { resolveReviewFilePath } from './reviewWorkspacePaths';

type AuxiliaryView = 'changes' | 'files' | null;

export interface BrokerReviewWorkspaceProps {
  active: boolean;
  projectId: string;
  sessionKey: string;
  rootPath: string;
  selection: WorkspaceSelection;
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  onSendLineComment: (comment: { filePath: string; line: number; content: string; comment: string }) => void;
  onRefreshChanges: () => void;
}

export function BrokerReviewWorkspace(props: BrokerReviewWorkspaceProps) {
  return (
    <ProjectProvider overrideProjectRoot={props.rootPath} workspaceBoundaryRoot={props.rootPath} projectScopeId={props.projectId}>
      <EditorProvider projectId={`${props.projectId}:review:${props.sessionKey}`}>
        <EditorTerminalSessionLifetimeOwner />
        <BrokerReviewWorkspaceContent {...props} />
      </EditorProvider>
    </ProjectProvider>
  );
}

function BrokerReviewWorkspaceContent({
  active,
  rootPath,
  selection,
  changes,
  isLoading,
  error,
  onSendLineComment,
  onRefreshChanges,
}: BrokerReviewWorkspaceProps) {
  const { openFile, openTerminal } = useEditor();
  const { projectId, projectRoot, projectRootStatus, workspaceBoundaryRoot } = useProject();
  const [auxiliaryView, setAuxiliaryView] = useState<AuxiliaryView>('changes');
  const [menuOpen, setMenuOpen] = useState(false);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const terminalCounter = useRef(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuPopoverRef = useRef<HTMLDivElement | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; right: number } | null>(null);

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectRoot, recursive: false, projectRoot: workspaceBoundaryRoot },
    {
      enabled: active && projectRootStatus === 'ready',
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
        setWorkspaceChange((current) => ({ version: (current?.version ?? 0) + 1, changedPaths: paths }));
      },
    },
  );

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || menuPopoverRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuPosition(null);
      return;
    }
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuPosition({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const activateEditor = useCallback(() => setAuxiliaryView(null), []);
  const handleOpenChange = useCallback(
    (entry: FileChangeEntry) => {
      if (entry.status === 'deleted') return;
      const path = resolveReviewFilePath(rootPath, entry.path);
      if (!path) {
        window.alert('O caminho deste arquivo não pertence à worktree revisada.');
        return;
      }
      openFile(path);
      activateEditor();
    },
    [activateEditor, openFile, rootPath],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectId) return;
    setMenuOpen(false);
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({ cols: 80, rows: 24, projectId, selection });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`);
      activateEditor();
    } catch (terminalError) {
      console.warn('[broker-review] failed to create terminal:', terminalError instanceof Error ? terminalError.message : String(terminalError));
      window.alert('Não foi possível abrir o terminal desta worktree.');
    }
  }, [activateEditor, openTerminal, projectId, selection]);

  const auxiliaryContent =
    auxiliaryView === 'changes' ? (
      <ChangesPanel
        changes={changes}
        isLoading={isLoading}
        error={error}
        emptyTitle="Worktree limpo"
        emptyDescription="Não há alterações staged, unstaged ou untracked neste worktree."
        showHeader={false}
        showRepositoryGroups={false}
        onSendLineComment={onSendLineComment}
        onOpenFile={handleOpenChange}
      />
    ) : (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--lk-bg-2)' }}>
        <CodeExplorer workspaceVersion={workspaceChange?.version ?? 0} changedPaths={workspaceChange?.changedPaths} onFileOpened={activateEditor} />
      </div>
    );

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: active ? 'flex' : 'none' }}>
      <CodeEditorArea
        workspaceChange={workspaceChange}
        auxiliaryActive={auxiliaryView !== null}
        auxiliaryContent={auxiliaryContent}
        onEditorTabActivate={activateEditor}
        terminalSelection={selection}
        onFileSaved={onRefreshChanges}
        auxiliaryTabs={
          <>
            <WorkspaceTab label="Alterações" icon="Git" active={auxiliaryView === 'changes'} onSelect={() => setAuxiliaryView('changes')} />
            <WorkspaceTab label="Arquivos" icon="Folder" active={auxiliaryView === 'files'} onSelect={() => setAuxiliaryView('files')} />
          </>
        }
        trailingTabs={
          <div ref={menuRef} style={{ position: 'relative', display: 'flex', flexShrink: 0 }}>
            <button
              ref={triggerRef}
              type="button"
              className="lk-btn lk-ghost lk-icon"
              aria-label="Adicionar aba"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="Adicionar aba"
              onClick={() => setMenuOpen((open) => !open)}
              style={{
                width: 34,
                height: 34,
                minWidth: 34,
                minHeight: 34,
                borderRadius: 0,
                borderTop: '2px solid transparent',
                borderRight: '1px solid var(--lk-border)',
                borderBottom: 0,
                borderLeft: 0,
                boxShadow: 'none',
                boxSizing: 'border-box',
              }}
            >
              <Icon name="Plus" size="sm" />
            </button>
            {menuOpen && menuPosition
              ? createPortal(
                  <div
                    ref={menuPopoverRef}
                    role="menu"
                    aria-label="Adicionar ao workspace"
                    style={{ ...menuStyle, top: menuPosition.top, right: menuPosition.right }}
                  >
                    <MenuButton
                      icon="Folder"
                      label="Árvore de arquivos"
                      onClick={() => {
                        setAuxiliaryView('files');
                        setMenuOpen(false);
                      }}
                    />
                    <MenuButton icon="Terminal" label="Novo terminal" onClick={() => void handleNewTerminal()} />
                  </div>,
                  document.body,
                )
              : null}
          </div>
        }
      />
    </div>
  );
}

function WorkspaceTab({ label, icon, active, onSelect }: { label: string; icon: IconName; active: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={label}
      title={label}
      onClick={onSelect}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 34,
        height: 34,
        flexShrink: 0,
        boxSizing: 'border-box',
        border: 0,
        borderRight: '1px solid var(--lk-border)',
        borderTop: `2px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
        background: active ? 'var(--lk-bg)' : 'transparent',
        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
        cursor: 'pointer',
      }}
    >
      <Icon name={icon} size="sm" />
    </button>
  );
}

function MenuButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} style={menuButtonStyle}>
      <Icon name={icon} size="sm" />
      {label}
    </button>
  );
}

const menuStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 200,
  width: 180,
  padding: 4,
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 7,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-3)',
};

const menuButtonStyle: CSSProperties = {
  width: '100%',
  minHeight: 32,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  border: 0,
  borderRadius: 5,
  padding: '0 8px',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12,
  cursor: 'pointer',
};
