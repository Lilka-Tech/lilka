import type { CSSProperties, ReactNode, Ref } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

export type ReviewAuxiliaryView = 'changes' | 'files' | 'terminal' | 'sidechats';

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  showSideChatsOption = false,
  onSideChatsClick,
  filesToolbarContent,
  filesToolbarSlotRef,
  onNavigateToFilesRoot,
  expandToFill = false,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  showSideChatsOption?: boolean;
  onSideChatsClick?: () => void;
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
    if (view === 'terminal' || view === 'sidechats') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('changes');
  };

  const handleFilesClick = () => {
    if (view === 'files') {
      onNavigateToFilesRoot?.();
      return;
    }
    if (view === 'terminal' || view === 'sidechats') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('files');
  };

  const handleTerminalClick = () => {
    if (view !== 'terminal') onViewChange('terminal');
  };

  const handleSideChatsClick = () => {
    onSideChatsClick?.();
    if (view !== 'sidechats') onViewChange('sidechats');
  };

  return (
    <div
      style={{
        ...viewToggleWrapStyle,
        ...(expandToFill ? viewToggleFillStyle : null),
      }}
      role="toolbar"
      aria-label={uiText('projects.side.panel.view.f35076')}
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
              aria-label={uiText('chat.changes.bf529a')}
              title={uiText('chat.changes.bf529a')}
            >
              <Icon name="Git" size="sm" />
            </button>
          ) : null}
          <button
            type="button"
            className="lk-btn lk-ghost"
            style={modeButtonStyle(view === 'terminal', showSideChatsOption)}
            onClick={handleTerminalClick}
            aria-pressed={view === 'terminal'}
            aria-label="Terminal"
            title="Terminal"
          >
            <Icon name="Terminal" size="sm" />
          </button>
          {showSideChatsOption ? (
            <button
              type="button"
              className="lk-btn lk-ghost"
              style={modeButtonStyle(view === 'sidechats', false)}
              onClick={handleSideChatsClick}
              aria-pressed={view === 'sidechats'}
              aria-label={uiText('sideChats.title')}
              title={uiText('sideChats.title')}
            >
              <Icon name="Chat" size="sm" />
            </button>
          ) : null}
        </div>
        <div style={filesGroupStyle(expandToFill)}>
          <button
            type="button"
            className="lk-btn lk-ghost"
            style={modeButtonStyle(view === 'files', true)}
            onClick={handleFilesClick}
            aria-pressed={view === 'files'}
            aria-label={uiText('components.files.be74c5')}
            title={uiText('components.files.be74c5')}
          >
            <Icon name="Folder" size="sm" />
          </button>
          <div role="group" ref={filesToolbarSlotRef} style={filesToolbarSlotStyle} aria-label={uiText('code.explorer.tools.fd0247')}>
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
