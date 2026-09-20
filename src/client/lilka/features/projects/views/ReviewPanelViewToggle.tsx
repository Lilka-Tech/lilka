import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

export type ReviewAuxiliaryView = 'changes' | 'files' | 'terminal' | 'sidechats' | 'subagents';

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  showSideChatsOption = false,
  onSideChatsClick,
  onNavigateToFilesRoot,
  expandToFill = false,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  showSideChatsOption?: boolean;
  onSideChatsClick?: () => void;
  onNavigateToFilesRoot?: () => void;
  expandToFill?: boolean;
}) {
  const handleChangesClick = () => {
    if (view === 'changes') {
      onNavigateToFilesRoot?.();
      onViewChange('files');
      return;
    }
    if (view === 'terminal' || view === 'sidechats' || view === 'subagents') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('changes');
  };

  const handleFilesClick = () => {
    if (view === 'files') {
      onNavigateToFilesRoot?.();
      return;
    }
    if (view === 'terminal' || view === 'sidechats' || view === 'subagents') {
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

  const handleSubagentsClick = () => {
    if (view !== 'subagents') onViewChange('subagents');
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
          <Button
            type="button"
            variant="ghost"
            iconOnly
            style={modeButtonStyle(view === 'files', view === 'files')}
            onClick={handleFilesClick}
            aria-pressed={view === 'files'}
            aria-label={uiText('components.files.be74c5')}
            title={uiText('components.files.be74c5')}
          >
            <Icon name="Folder" size="sm" />
          </Button>
          {showChangesOption ? (
            <Button
              type="button"
              variant="ghost"
              iconOnly
              style={modeButtonStyle(view === 'changes', true)}
              onClick={handleChangesClick}
              aria-pressed={view === 'changes'}
              aria-label={uiText('chat.changes.bf529a')}
              title={uiText('chat.changes.bf529a')}
            >
              <Icon name="Git" size="sm" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            iconOnly
            style={modeButtonStyle(view === 'terminal', showSideChatsOption)}
            onClick={handleTerminalClick}
            aria-pressed={view === 'terminal'}
            aria-label="Terminal"
            title="Terminal"
          >
            <Icon name="Terminal" size="sm" />
          </Button>
          {showSideChatsOption ? (
            <Button
              type="button"
              variant="ghost"
              iconOnly
              style={modeButtonStyle(view === 'sidechats', false)}
              onClick={handleSideChatsClick}
              aria-pressed={view === 'sidechats'}
              aria-label={uiText('sideChats.title')}
              title={uiText('sideChats.title')}
            >
              <Icon name="Chat" size="sm" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            iconOnly
            style={modeButtonStyle(view === 'subagents', false)}
            onClick={handleSubagentsClick}
            aria-pressed={view === 'subagents'}
            aria-label={uiText('subagentDialogue.title')}
            title={uiText('subagentDialogue.title')}
          >
            <Icon name="Agents" size="sm" />
          </Button>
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
  justifyContent: 'flex-start',
};

const viewToggleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
  width: '100%',
  justifyContent: 'flex-start',
};

const groupShellStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 2,
  height: 28,
  border: 0,
  borderRadius: 6,
  overflow: 'visible',
  boxSizing: 'border-box',
  flexShrink: 0,
};

const modeGroupStyle: CSSProperties = {
  ...groupShellStyle,
};

function modeButtonStyle(active: boolean, _showDivider: boolean): CSSProperties {
  return {
    width: 28,
    height: 28,
    minWidth: 28,
    minHeight: 28,
    padding: 0,
    border: 'none',
    boxShadow: 'none',
    borderRadius: 6,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    cursor: 'pointer',
    flexShrink: 0,
  };
}
