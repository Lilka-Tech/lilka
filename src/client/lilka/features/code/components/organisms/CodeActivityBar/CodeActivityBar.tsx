import type { CSSProperties } from 'react';

export type CodeActivityPanel = 'files' | 'search';

interface ActivityItem {
  id: CodeActivityPanel;
  codiconClass: string;
  label: string;
}

const ITEMS: readonly ActivityItem[] = [
  { id: 'files', codiconClass: 'codicon-files', label: 'Files' },
  { id: 'search', codiconClass: 'codicon-search', label: 'Search' },
];

const railStyle: CSSProperties = {
  width: 44,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '8px 0',
  gap: 4,
};

export interface CodeActivityBarProps {
  activePanel: CodeActivityPanel;
  onPanelChange: (panel: CodeActivityPanel) => void;
  onSelectFolder?: () => void;
  onRefresh?: () => void;
}

export function CodeActivityBar({ activePanel, onPanelChange, onSelectFolder, onRefresh }: CodeActivityBarProps) {
  const buttonBase: CSSProperties = {
    width: 36,
    height: 36,
    borderRadius: 6,
    border: 0,
    background: 'transparent',
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
    position: 'relative',
  };

  return (
    <div style={railStyle} role="tablist" aria-label="Code activity bar">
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
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <i className={`codicon ${item.codiconClass}`} style={{ fontSize: 18, color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)' }} />
          </button>
        );
      })}
      <span style={{ flex: 1 }} />
      {onSelectFolder && (
        <button type="button" title="Selecionar pasta" aria-label="Selecionar pasta" onClick={onSelectFolder} style={buttonBase}>
          <i className="codicon codicon-folder-opened" style={{ fontSize: 18, color: 'var(--lk-fg-3)' }} />
        </button>
      )}
      {onRefresh && (
        <button type="button" title="Recarregar explorer" aria-label="Recarregar explorer" onClick={onRefresh} style={buttonBase}>
          <i className="codicon codicon-refresh" style={{ fontSize: 18, color: 'var(--lk-fg-3)' }} />
        </button>
      )}
    </div>
  );
}
