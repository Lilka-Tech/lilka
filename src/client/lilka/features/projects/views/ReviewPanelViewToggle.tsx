import type { CSSProperties, ReactNode, Ref } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type ReviewAuxiliaryView = 'changes' | 'files' | 'terminal';

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  filesToolbarContent,
  filesToolbarSlotRef,
  onNavigateToFilesRoot,
  expandToFill = false,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  filesToolbarContent?: ReactNode;
  filesToolbarSlotRef?: Ref<HTMLDivElement>;
  onNavigateToFilesRoot?: () => void;
  expandToFill?: boolean;
}) {
  const handleChangesClick = () => {
    if (view === 'changes') {
      onNavigateToFilesRoot?.();
      onViewChange('files');
      return;
    }
    if (view === 'terminal') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('changes');
  };

  const handleFilesClick = () => {
    if (view === 'files') {
      onNavigateToFilesRoot?.();
      return;
    }
    if (view === 'terminal') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('files');
  };

  const handleTerminalClick = () => {
    if (view !== 'terminal') onViewChange('terminal');
  };

  return (
    <div
      style={{
        ...viewToggleWrapStyle,
        ...(expandToFill ? viewToggleFillStyle : null),
      }}
      role="toolbar"
      aria-label="Visualização do painel lateral"
    >
      <div style={viewToggleRowStyle}>
        <div style={modeGroupStyle}>
          {showChangesOption ? (
            <button
              type="button"
              className="lk-btn lk-ghost"
              style={modeButtonStyle(view === 'changes', true)}
              onClick={handleChangesClick}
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
            style={modeButtonStyle(view === 'terminal', false)}
            onClick={handleTerminalClick}
            aria-pressed={view === 'terminal'}
            aria-label="Terminal"
            title="Terminal"
          >
            <Icon name="Terminal" size="sm" />
          </button>
        </div>
        <div style={filesGroupStyle(expandToFill)}>
          <button
            type="button"
            className="lk-btn lk-ghost"
            style={modeButtonStyle(view === 'files', true)}
            onClick={handleFilesClick}
            aria-pressed={view === 'files'}
            aria-label="Arquivos"
            title="Arquivos"
          >
            <Icon name="Folder" size="sm" />
          </button>
          <div role="group" ref={filesToolbarSlotRef} style={filesToolbarSlotStyle} aria-label="Ferramentas do explorador">
            {!filesToolbarSlotRef ? filesToolbarContent : null}
          </div>
        </div>
      </div>
    </div>
  );
}

const viewToggleWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  minWidth: 0,
};

const viewToggleFillStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  justifyContent: 'flex-end',
};

const viewToggleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
  width: '100%',
  justifyContent: 'flex-end',
};

const groupShellStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  height: 22,
  border: '1px solid var(--lk-border)',
  borderRadius: 3,
  overflow: 'hidden',
  boxSizing: 'border-box',
  flexShrink: 0,
};

const modeGroupStyle: CSSProperties = {
  ...groupShellStyle,
};

function filesGroupStyle(expandToFill: boolean): CSSProperties {
  return {
    ...groupShellStyle,
    flex: expandToFill ? '1 1 0' : '0 1 auto',
    minWidth: expandToFill ? 180 : 0,
    maxWidth: expandToFill ? '100%' : undefined,
  };
}

const filesToolbarSlotStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  gap: 0,
  minWidth: 0,
  flex: 1,
  height: 22,
  padding: 0,
  boxSizing: 'border-box',
};

function modeButtonStyle(active: boolean, showDivider: boolean): CSSProperties {
  return {
    width: 28,
    height: 22,
    minWidth: 28,
    minHeight: 22,
    padding: 0,
    border: 'none',
    borderRight: showDivider ? '1px solid var(--lk-border)' : 'none',
    boxShadow: 'none',
    borderRadius: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    cursor: 'pointer',
    flexShrink: 0,
  };
}
