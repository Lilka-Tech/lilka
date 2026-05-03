import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

export type CodeActivityPanel = 'files' | 'search';

interface ActivityItem {
  id: CodeActivityPanel;
  icon: IconName;
  label: string;
}

const ITEMS: readonly ActivityItem[] = [
  { id: 'files', icon: 'Folder', label: 'Files' },
  { id: 'search', icon: 'Search', label: 'Search' },
];

const toolbarStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  height: 30,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  background: 'transparent',
};

const buttonBase: CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 6,
  border: 0,
  background: 'transparent',
  cursor: 'pointer',
  display: 'grid',
  placeItems: 'center',
  color: 'var(--lk-fg-3)',
};

export interface CodeActivityBarProps {
  activePanel: CodeActivityPanel;
  onPanelChange: (panel: CodeActivityPanel) => void;
  onSelectFolder?: () => void;
  onRefresh?: () => void;
  onToggleTerminal?: () => void;
  terminalOpen?: boolean;
}

export function CodeActivityBar({ activePanel, onPanelChange, onSelectFolder, onRefresh, onToggleTerminal, terminalOpen = false }: CodeActivityBarProps) {
  return (
    <div style={toolbarStyle} role="tablist" aria-label="Code activity bar">
      {ITEMS.map((item) => {
        const active = item.id === activePanel;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-pressed={active}
            onClick={() => onPanelChange(item.id)}
            style={{
              ...buttonBase,
              background: active ? 'var(--lk-panel)' : 'transparent',
              color: active ? 'var(--lk-fg)' : buttonBase.color,
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon name={item.icon} size="md" />
          </button>
        );
      })}
      {onToggleTerminal && (
        <button
          type="button"
          title={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
          aria-label={terminalOpen ? 'Ocultar terminal' : 'Abrir terminal'}
          aria-pressed={terminalOpen}
          onClick={onToggleTerminal}
          style={{
            ...buttonBase,
            background: terminalOpen ? 'var(--lk-panel)' : 'transparent',
            color: terminalOpen ? 'var(--lk-fg)' : buttonBase.color,
            boxShadow: terminalOpen ? 'var(--lk-sh-1)' : 'none',
          }}
        >
          <Icon name="Terminal" size="md" />
        </button>
      )}
      <span style={{ flex: 1 }} />
      {onSelectFolder && (
        <button type="button" title="Selecionar pasta" aria-label="Selecionar pasta" onClick={onSelectFolder} style={buttonBase}>
          <Icon name="FolderOpen" size="md" />
        </button>
      )}
      {onRefresh && (
        <button type="button" title="Recarregar explorer" aria-label="Recarregar explorer" onClick={onRefresh} style={buttonBase}>
          <Icon name="Refresh" size="md" />
        </button>
      )}
    </div>
  );
}
