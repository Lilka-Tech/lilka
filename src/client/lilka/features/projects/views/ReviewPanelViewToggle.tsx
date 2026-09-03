import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type ReviewAuxiliaryView = 'changes' | 'files' | 'terminal';

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  onTerminalClick,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  onTerminalClick?: () => void;
}) {
  const handleTerminalClick = () => {
    if (view === 'terminal') onTerminalClick?.();
    else onViewChange('terminal');
  };

  return (
    <div style={viewToggleWrapStyle} role="toolbar" aria-label="Visualização do painel lateral">
      <div style={modeToggleStyle}>
        {showChangesOption ? (
          <button
            type="button"
            className="lk-btn lk-ghost"
            style={modeButtonStyle(view === 'changes')}
            onClick={() => onViewChange('changes')}
            aria-pressed={view === 'changes'}
            aria-label="Alterações"
            title="Alterações"
          >
            <Icon name="Git" size="sm" />
          </button>
        ) : null}
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={modeButtonStyle(view === 'files')}
          onClick={() => onViewChange('files')}
          aria-pressed={view === 'files'}
          aria-label="Arquivos"
          title="Arquivos"
        >
          <Icon name="Folder" size="sm" />
        </button>
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={modeButtonStyle(view === 'terminal')}
          onClick={handleTerminalClick}
          aria-pressed={view === 'terminal'}
          aria-label="Terminal"
          title="Terminal"
        >
          <Icon name="Terminal" size="sm" />
        </button>
      </div>
    </div>
  );
}

const viewToggleWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
};

const modeToggleStyle: CSSProperties = {
  display: 'inline-flex',
  border: '1px solid var(--lk-border)',
  borderRadius: 3,
  overflow: 'hidden',
  flexShrink: 0,
};

function modeButtonStyle(active: boolean): CSSProperties {
  return {
    width: 28,
    height: 22,
    minWidth: 28,
    minHeight: 22,
    padding: 0,
    border: 'none',
    boxShadow: 'none',
    borderRadius: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    cursor: 'pointer',
  };
}
