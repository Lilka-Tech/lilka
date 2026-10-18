import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { type ReviewAuxiliaryView, useWorkPanelTabsHost } from './workPanelTabsHostContext';
import { useWorkRightPanelExpand } from './workRightPanelExpandContext';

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
  const panelExpand = useWorkRightPanelExpand();
  const tabsHost = useWorkPanelTabsHost();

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
      style={{
        ...(expandToFill ? viewToggleFillStyle : null),
      }}
      role="toolbar"
      aria-label={uiText('projects.side.panel.view.f35076')}
    >
      {panelExpand ? (
        <button
          type="button"
          className="lk-work-aux-nav__expand"
          aria-pressed={panelExpand.expanded}
          aria-label={panelExpand.expanded ? uiText('projects.restore.side.panel.width.8f2c41') : uiText('projects.expand.side.panel.full.7e1b90')}
          title={panelExpand.expanded ? uiText('projects.restore.side.panel.width.8f2c41') : uiText('projects.expand.side.panel.full.7e1b90')}
          onClick={panelExpand.toggleExpanded}
        >
          <Icon name={panelExpand.expanded ? 'Minimize' : 'Maximize'} size="sm" />
        </button>
      ) : null}

      {showConversationsOption ? (
        <AuxiliarySegment viewKey="conversations" activeView={view} icon="Chat" label={uiText('work.threads')} onClick={handleConversationsClick} />
      ) : null}

      <AuxiliarySegment
        viewKey="files"
        activeView={view}
        expandable
        icon="Folder"
        label={uiText('components.files.be74c5')}
        onClick={handleFilesClick}
        tabsHostRef={tabsHost?.setFilesHostEl}
      />

      {showChangesOption ? (
        <AuxiliarySegment viewKey="changes" activeView={view} icon="Git" label={uiText('chat.changes.bf529a')} onClick={handleChangesClick} />
      ) : null}

      <AuxiliarySegment
        viewKey="terminal"
        activeView={view}
        expandable
        icon="Terminal"
        label={uiText('projects.review.terminal')}
        onClick={() => {
          if (view !== 'terminal') onViewChange('terminal');
        }}
        tabsHostRef={tabsHost?.setTerminalHostEl}
      />

      <AuxiliarySegment viewKey="tasks" activeView={view} icon="Agency" label={uiText('work.agencyTasks')} onClick={() => onViewChange('tasks')} />

      <AuxiliarySegment
        viewKey="browser"
        activeView={view}
        expandable
        icon="Web"
        label={uiText('components.browser.d4fd11')}
        onClick={() => {
          if (view !== 'browser') onViewChange('browser');
        }}
        tabsHostRef={tabsHost?.setBrowserHostEl}
      />
    </div>
  );
}

function AuxiliarySegment({
  viewKey,
  activeView,
  expandable = false,
  icon,
  label,
  onClick,
  tabsHostRef,
}: {
  viewKey: ReviewAuxiliaryView;
  activeView: ReviewAuxiliaryView;
  expandable?: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
  tabsHostRef?: (node: HTMLDivElement | null) => void;
}) {
  const active = activeView === viewKey;
  return (
    <div className="lk-work-aux-segment" data-active={active ? 'true' : 'false'} data-expandable={expandable ? 'true' : 'false'} data-view={viewKey}>
      <button type="button" className="lk-work-aux-segment__trigger" aria-pressed={active} aria-label={label} title={label} onClick={onClick}>
        <Icon name={icon} size="sm" />
      </button>
      {expandable ? <div className="lk-work-aux-segment__tabs" ref={tabsHostRef} /> : null}
    </div>
  );
}

const viewToggleFillStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
};
