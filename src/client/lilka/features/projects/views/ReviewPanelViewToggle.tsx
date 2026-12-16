import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { ReviewAuxiliaryView } from './workPanelTabsHostContext';

export type { ReviewAuxiliaryView };

type Segment = {
  key: ReviewAuxiliaryView;
  icon: IconName;
  label: string;
  onClick: () => void;
};

export function ReviewPanelViewToggle({
  view,
  onViewChange,
  showChangesOption = true,
  showConversationsOption = false,
  showTasksOption = false,
  onNavigateToFilesRoot,
  onNavigateToTerminalRoot,
  onNavigateToBrowserRoot,
  onNavigateToTasksRoot,
  expandToFill = false,
  split = false,
  middle,
}: {
  view: ReviewAuxiliaryView;
  onViewChange: (view: ReviewAuxiliaryView) => void;
  showChangesOption?: boolean;
  showConversationsOption?: boolean;
  showTasksOption?: boolean;
  onNavigateToFilesRoot?: () => void;
  onNavigateToTerminalRoot?: () => void;
  onNavigateToBrowserRoot?: () => void;
  onNavigateToTasksRoot?: () => void;
  expandToFill?: boolean;
  /** Active view on the left, remaining views on the right, with `middle` between them. */
  split?: boolean;
  middle?: ReactNode;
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

  const segments: Segment[] = [];
  if (showConversationsOption)
    segments.push({
      key: 'conversations',
      icon: 'Chat',
      label: uiText('work.threads'),
      onClick: handleConversationsClick,
    });
  if (showTasksOption || view === 'tasks')
    segments.push({
      key: 'tasks',
      icon: 'Agency',
      label: uiText('work.agencyTasks'),
      onClick: () => {
        if (view === 'tasks') {
          onNavigateToTasksRoot?.();
          return;
        }
        onViewChange('tasks');
      },
    });
  segments.push({
    key: 'files',
    icon: 'Folder',
    label: uiText('components.files.be74c5'),
    onClick: handleFilesClick,
  });
  if (showChangesOption)
    segments.push({
      key: 'changes',
      icon: 'Git',
      label: uiText('chat.changes.bf529a'),
      onClick: handleChangesClick,
    });
  segments.push({
    key: 'terminal',
    icon: 'Terminal',
    label: uiText('projects.review.terminal'),
    onClick: () => {
      if (view === 'terminal') {
        onNavigateToTerminalRoot?.();
        return;
      }
      onViewChange('terminal');
    },
  });
  segments.push({
    key: 'browser',
    icon: 'Web',
    label: uiText('components.browser.d4fd11'),
    onClick: () => {
      if (view === 'browser') {
        onNavigateToBrowserRoot?.();
        return;
      }
      onViewChange('browser');
    },
  });

  const others = segments.filter((segment) => segment.key !== view);

  return (
    <div
      className="lk-work-aux-nav"
      data-split={split ? 'true' : 'false'}
      style={expandToFill ? viewToggleFillStyle : undefined}
      role="toolbar"
      aria-orientation="horizontal"
      aria-label={uiText('projects.side.panel.view.f35076')}
    >
      {split ? (
        <>
          {/* The open view is represented by its pinned tab in the middle. */}
          {middle ? <div className="lk-work-aux-middle">{middle}</div> : null}
          <div className="lk-work-aux-group">
            {others.map((segment) => (
              <AuxiliarySegment key={segment.key} segment={segment} active={false} />
            ))}
          </div>
        </>
      ) : (
        segments.map((segment) => <AuxiliarySegment key={segment.key} segment={segment} active={segment.key === view} />)
      )}
    </div>
  );
}

function AuxiliarySegment({ segment, active }: { segment: Segment; active: boolean }) {
  return (
    <div className="lk-work-aux-segment" data-active={active ? 'true' : 'false'} data-view={segment.key}>
      <button
        type="button"
        className="lk-work-aux-segment__trigger"
        aria-pressed={active}
        aria-label={segment.label}
        title={segment.label}
        onClick={segment.onClick}
      >
        <Icon name={segment.icon} size="sm" />
      </button>
    </div>
  );
}

const viewToggleFillStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
};
