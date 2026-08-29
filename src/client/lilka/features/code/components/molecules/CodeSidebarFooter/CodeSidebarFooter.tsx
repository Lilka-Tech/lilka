import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, useCallback, useRef } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { trpcClient } from '@/client/lilka/service';
import { CodeFileSearchField } from '../CodeFileSearchField';

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 6px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

const iconButtonStyle: CSSProperties = {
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

export function CodeSidebarFooter() {
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const { openFile, openTerminal } = useEditor();
  const { projectRoot, projectId } = useProject();
  const showProtectedFiles = !preferences.codeHideConfiguredFiles;
  const terminalCounterRef = useRef(0);

  const handleNewTerminal = useCallback(async () => {
    if (!projectRoot || !projectId) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({
        cols: 80,
        rows: 24,
        projectId,
      });
      terminalCounterRef.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounterRef.current}`);
    } catch (error) {
      console.warn('[code] failed to create terminal session:', error instanceof Error ? error.message : String(error));
    }
  }, [openTerminal, projectId, projectRoot]);

  return (
    <div role="toolbar" style={footerStyle} aria-label="Ferramentas do explorador">
      <button
        type="button"
        aria-pressed={!showProtectedFiles}
        aria-label={showProtectedFiles ? 'Ocultar arquivos protegidos' : 'Mostrar arquivos protegidos'}
        title={showProtectedFiles ? 'Ocultar arquivos protegidos' : 'Mostrar arquivos protegidos'}
        onClick={() => updatePreferences({ codeHideConfiguredFiles: showProtectedFiles })}
        style={{
          ...iconButtonStyle,
          color: showProtectedFiles ? 'var(--lk-fg-3)' : 'var(--lk-accent)',
        }}
      >
        <Icon name={showProtectedFiles ? 'Eye' : 'EyeOff'} size="sm" />
      </button>
      <button
        type="button"
        aria-label="Novo terminal"
        title="Novo terminal"
        disabled={!projectRoot || !projectId}
        onClick={() => void handleNewTerminal()}
        style={{
          ...iconButtonStyle,
          color: 'var(--lk-fg-3)',
          opacity: projectRoot ? 1 : 0.4,
          cursor: projectRoot ? 'pointer' : 'not-allowed',
        }}
      >
        <Icon name="Terminal" size="sm" />
      </button>
      <CodeFileSearchField onOpenFile={openFile} />
    </div>
  );
}
