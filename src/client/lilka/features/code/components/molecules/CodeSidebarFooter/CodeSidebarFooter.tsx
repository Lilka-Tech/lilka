import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { CodeFileSearchField } from '../CodeFileSearchField';

export interface CodeSidebarFooterProps {
  terminalOpen: boolean;
  onToggleTerminal: () => void;
}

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

export function CodeSidebarFooter({ terminalOpen, onToggleTerminal }: CodeSidebarFooterProps) {
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const { openFile } = useEditor();
  const showProtectedFiles = !preferences.codeHideConfiguredFiles;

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
      <CodeFileSearchField onOpenFile={openFile} />
      <button
        type="button"
        aria-pressed={terminalOpen}
        aria-label={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
        title={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
        onClick={onToggleTerminal}
        style={{
          ...iconButtonStyle,
          background: terminalOpen ? 'var(--lk-panel)' : 'transparent',
          color: terminalOpen ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
        }}
      >
        <Icon name="Terminal" size="sm" />
      </button>
    </div>
  );
}
