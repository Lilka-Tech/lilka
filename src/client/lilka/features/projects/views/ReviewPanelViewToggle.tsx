import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { ReviewAuxiliaryView } from './workPanelTabsHostContext';

export type { ReviewAuxiliaryView };

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  showConversationsOption = false,
  onNavigateToFilesRoot,
  expandToFill = false,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  showConversationsOption?: boolean;
  onNavigateToFilesRoot?: () => void;
  expandToFill?: boolean;
}) {
  const handleChangesClick = () => {
    if (view === 'changes') {
      onNavigateToFilesRoot?.();
      onViewChange('files');
      return;
    }
    if (view === 'terminal' || view === 'subagents' || view === 'browser') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('changes');
  };

  const handleConversationsClick = () => {
    if (view === 'conversations') return;
    if (view === 'terminal' || view === 'subagents' || view === 'browser') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('conversations');
  };

  const handleFilesClick = () => {
    if (view === 'files') {
      onNavigateToFilesRoot?.();
      return;
    }
    if (view === 'terminal' || view === 'subagents' || view === 'browser') {
      onNavigateToFilesRoot?.();
    }
    onViewChange('files');
  };

  return (
    <div
      className="lk-work-aux-nav"
      style={expandToFill ? viewToggleFillStyle : undefined}
      role="toolbar"
      aria-orientation="vertical"
      aria-label={uiText('projects.side.panel.view.f35076')}
    >
      {showConversationsOption ? (
        <AuxiliarySegment viewKey="conversations" activeView={view} icon="Chat" label={uiText('work.threads')} onClick={handleConversationsClick} />
      ) : null}

      <AuxiliarySegment viewKey="files" activeView={view} icon="Folder" label={uiText('components.files.be74c5')} onClick={handleFilesClick} />

      {showChangesOption ? (
        <AuxiliarySegment viewKey="changes" activeView={view} icon="Git" label={uiText('chat.changes.bf529a')} onClick={handleChangesClick} />
      ) : null}

      <AuxiliarySegment
        viewKey="terminal"
        activeView={view}
        icon="Terminal"
        label={uiText('projects.review.terminal')}
        onClick={() => {
          if (view !== 'terminal') onViewChange('terminal');
        }}
      />

      <AuxiliarySegment viewKey="tasks" activeView={view} icon="Agency" label={uiText('work.agencyTasks')} onClick={() => onViewChange('tasks')} />

      <AuxiliarySegment
        viewKey="browser"
        activeView={view}
        icon="Web"
        label={uiText('components.browser.d4fd11')}
        onClick={() => {
          if (view !== 'browser') onViewChange('browser');
        }}
      />
    </div>
  );
}

function AuxiliarySegment({
  viewKey,
  activeView,
  icon,
  label,
  onClick,
}: {
  viewKey: ReviewAuxiliaryView;
  activeView: ReviewAuxiliaryView;
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  const active = activeView === viewKey;
  return (
    <div className="lk-work-aux-segment" data-active={active ? 'true' : 'false'} data-view={viewKey}>
      <button type="button" className="lk-work-aux-segment__trigger" aria-pressed={active} aria-label={label} title={label} onClick={onClick}>
        <Icon name={icon} size="sm" />
      </button>
    </div>
  );
}

const viewToggleFillStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
};
