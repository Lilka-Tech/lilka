import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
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

  // Secondary views live behind one "more" menu so the rail stays four items.
  const secondary = [
    { key: 'tasks' as const, icon: 'Agency' as IconName, label: uiText('work.agencyTasks') },
    { key: 'browser' as const, icon: 'Web' as IconName, label: uiText('components.browser.d4fd11') },
  ];
  const activeSecondary = secondary.find((item) => item.key === view);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    focusFirstMenuItem(moreMenuRef.current);
    const onPointerDown = (event: MouseEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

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

      {activeSecondary ? (
        <AuxiliarySegment
          viewKey={activeSecondary.key}
          activeView={view}
          icon={activeSecondary.icon}
          label={activeSecondary.label}
          onClick={() => onViewChange(activeSecondary.key)}
        />
      ) : null}

      <div className="lk-work-aux-more" ref={moreRef}>
        <button
          type="button"
          className="lk-work-aux-segment__trigger"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-label={uiText('components.more.views')}
          title={uiText('components.more.views')}
          onClick={() => setMoreOpen((current) => !current)}
        >
          <Icon name="Dots" size="sm" />
        </button>
        {moreOpen ? (
          <div
            ref={moreMenuRef}
            role="menu"
            aria-label={uiText('components.more.views')}
            className="lk-work-aux-more__menu"
            onKeyDown={(event) => rovingFocusOnKeyDown(event)}
          >
            {secondary
              .filter((item) => item.key !== view)
              .map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  className="lk-work-aux-more__item"
                  onClick={() => {
                    setMoreOpen(false);
                    onViewChange(item.key);
                  }}
                >
                  <Icon name={item.icon} size="sm" />
                  {item.label}
                </button>
              ))}
          </div>
        ) : null}
      </div>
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
