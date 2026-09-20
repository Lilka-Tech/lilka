import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, useCallback, useMemo, useRef } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { resolveCodeExplorerRoot } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import { CodeFileSearchField } from '../CodeFileSearchField';

export const codeExplorerIconButtonStyle: CSSProperties = {
  width: 28,
  height: 28,
  minWidth: 28,
  borderRadius: 6,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  flexShrink: 0,
};

export interface CodeExplorerToolbarControlsProps {
  onOpenFile?: (path: string) => void;
  compact?: boolean;
}

export function CodeExplorerToolbarControls({ onOpenFile, compact = false }: CodeExplorerToolbarControlsProps) {
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const { openFile } = useEditor();
  const showProtectedFiles = !preferences.codeHideConfiguredFiles;
  const handleOpenFile = onOpenFile ?? openFile;
  const iconButtonStyle = compact ? compactIconButtonStyle : codeExplorerIconButtonStyle;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: compact ? 6 : 4,
        minWidth: 0,
        width: compact ? '100%' : undefined,
        flex: compact ? 1 : undefined,
        height: compact ? 30 : undefined,
        padding: compact ? 2 : undefined,
        border: compact ? '1px solid var(--lk-border)' : undefined,
        borderRadius: compact ? 7 : undefined,
        background: compact ? 'var(--lk-bg)' : undefined,
        boxShadow: compact ? 'inset 0 1px 0 color-mix(in srgb, var(--lk-fg) 4%, transparent)' : undefined,
      }}
    >
      <button
        type="button"
        aria-pressed={!showProtectedFiles}
        aria-label={showProtectedFiles ? uiText('code.hide.protected.files.0f902d') : uiText('code.show.protected.files.5a4295')}
        title={showProtectedFiles ? uiText('code.hide.protected.files.0f902d') : uiText('code.show.protected.files.5a4295')}
        onClick={() => updatePreferences({ codeHideConfiguredFiles: showProtectedFiles })}
        style={{
          ...iconButtonStyle,
          height: compact ? '100%' : iconButtonStyle.height,
          alignSelf: compact ? 'center' : undefined,
          borderRadius: compact ? 4 : iconButtonStyle.borderRadius,
          color: showProtectedFiles ? 'var(--lk-fg-3)' : 'var(--lk-accent)',
          background: !showProtectedFiles && compact ? 'var(--lk-accent-soft)' : 'transparent',
        }}
      >
        <Icon name={showProtectedFiles ? 'Eye' : 'EyeOff'} size="sm" />
      </button>
      <CodeFileSearchField onOpenFile={handleOpenFile} compact={compact} />
    </div>
  );
}

const compactIconButtonStyle: CSSProperties = {
  width: 26,
  height: 26,
  minWidth: 26,
  minHeight: 26,
  borderRadius: 5,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
  padding: 0,
};

function toolbarStyle(placement: 'top' | 'bottom'): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    padding: placement === 'top' ? '6px 8px' : '6px 6px 8px',
    borderTop: placement === 'bottom' ? '1px solid var(--lk-border)' : undefined,
    borderBottom: placement === 'top' ? '1px solid var(--lk-border)' : undefined,
    background: 'var(--lk-bg-2)',
    flexShrink: 0,
  };
}

export interface CodeExplorerToolbarProps {
  placement?: 'top' | 'bottom';
  showTerminalButton?: boolean;
  onOpenFile?: (path: string) => void;
}

export function CodeExplorerToolbar({ placement = 'bottom', showTerminalButton = false, onOpenFile }: CodeExplorerToolbarProps) {
  const { openTerminal } = useEditor();
  const { projectRoot, projectId, configuredProjectRoot } = useProject();
  const terminalCounterRef = useRef(0);
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });
  const terminalWorktreePath = useMemo(
    () =>
      resolveCodeExplorerRoot({
        preferredWorktreePath: projectRoot,
        projectRoot,
        projectFolderPath: configuredProjectRoot || projectRoot,
        repositories: worktrees.data?.repositories,
      }),
    [configuredProjectRoot, projectRoot, worktrees.data?.repositories],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectRoot || !projectId || !terminalWorktreePath) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({
        cols: 80,
        rows: 24,
        projectId,
        worktreePath: terminalWorktreePath,
      });
      terminalCounterRef.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounterRef.current}`, { activate: false });
    } catch (error) {
      console.warn('[code] failed to create terminal session:', error instanceof Error ? error.message : String(error));
    }
  }, [openTerminal, projectId, projectRoot, terminalWorktreePath]);

  return (
    <div role="toolbar" style={toolbarStyle(placement)} aria-label={uiText('code.explorer.tools.fd0247')}>
      <CodeExplorerToolbarControls onOpenFile={onOpenFile} />
      {showTerminalButton ? (
        <button
          type="button"
          aria-label={uiText('code.new.terminal.ca1e38')}
          title={uiText('code.new.terminal.ca1e38')}
          disabled={!projectRoot || !projectId}
          onClick={() => void handleNewTerminal()}
          style={{
            ...codeExplorerIconButtonStyle,
            color: 'var(--lk-fg-3)',
            opacity: projectRoot ? 1 : 0.4,
            cursor: projectRoot ? 'pointer' : 'not-allowed',
          }}
        >
          <Icon name="Terminal" size="sm" />
        </button>
      ) : null}
    </div>
  );
}
