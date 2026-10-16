import { type CSSProperties, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { editorTabStyle } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { t as uiText } from '@/client/lilka/i18n';

export type SubagentTabViewMode = 'conversation' | 'activity';

export type SubagentTabAction = 'show-activity' | 'show-conversation' | 'close';

export interface SubagentTabProps {
  id: string;
  title: string;
  selected: boolean;
  docked: boolean;
  tabIndex: number;
  /** A generation is currently running for this subagent. */
  generating?: boolean;
  /** A completed reply the user has not opened yet. */
  unread?: boolean;
  /** Which view the tab currently shows (drives the 3-dot menu toggle). */
  viewMode: SubagentTabViewMode;
  onSelect: (id: string) => void;
  onAction: (id: string, action: SubagentTabAction) => void;
}

const generatingDotStyle: CSSProperties = {
  width: 7,
  height: 7,
  borderRadius: '50%',
  background: 'var(--lk-accent)',
  flexShrink: 0,
};

const unreadBadgeStyle: CSSProperties = {
  width: 7,
  height: 7,
  borderRadius: '50%',
  background: 'var(--lk-danger, #e5484d)',
  flexShrink: 0,
};

/**
 * SubagentTab — a single subagent tab in the subagents list. Mirrors the main
 * chat sidebar's activity model: a pulsing dot while a generation runs and an
 * unread marker when a background reply completes unseen. A 3-dot menu toggles
 * between the conversable pane and the live activity view.
 */
export function SubagentTab({ id, title, selected, docked, tabIndex, generating, unread, viewMode, onSelect, onAction }: SubagentTabProps) {
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
    }
  };

  const handleClose = (event: MouseEvent) => {
    event.stopPropagation();
    onAction(id, 'close');
  };

  return (
    <div
      role="tab"
      aria-selected={selected}
      tabIndex={tabIndex}
      title={title}
      data-subagent-id={id}
      data-generating={generating ? 'true' : 'false'}
      data-unread={unread ? 'true' : 'false'}
      onClick={() => onSelect(id)}
      onKeyDown={handleKeyDown}
      style={editorTabStyle(selected, false, docked)}
    >
      <Icon name="Agents" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
      {generating ? <span role="img" aria-label={uiText('subagents.generating')} data-testid="subagent-generating-dot" style={generatingDotStyle} /> : null}
      {unread && !generating ? (
        <span role="img" aria-label={uiText('subagents.unread', { value0: 1 })} data-testid="subagent-unread-badge" style={unreadBadgeStyle} />
      ) : null}
      <ActionMenu<SubagentTabAction>
        ariaLabel={uiText('subagents.menu.aria')}
        minWidth={200}
        items={[
          viewMode === 'activity'
            ? { action: 'show-conversation', label: uiText('subagents.showConversation'), icon: <Icon name="Chat" size="sm" /> }
            : { action: 'show-activity', label: uiText('subagents.showActivity'), icon: <Icon name="Activity" size="sm" /> },
          { action: 'close', label: uiText('subagents.close.tab.aria'), icon: <Icon name="X" size="sm" />, separatorBefore: true },
        ]}
        onAction={(action) => onAction(id, action)}
        trigger={(open, toggle) => (
          <button
            type="button"
            aria-label={uiText('subagents.menu.aria')}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 14,
              height: 14,
              border: 0,
              background: 'transparent',
              color: 'var(--lk-fg-4)',
              cursor: 'pointer',
              borderRadius: 3,
              flexShrink: 0,
            }}
          >
            <Icon name="Dots" size="sm" style={{ width: 12, height: 12 }} />
          </button>
        )}
      />
      <button
        type="button"
        aria-label={uiText('subagents.close.tab.aria')}
        onClick={handleClose}
        style={{
          marginLeft: 2,
          display: 'grid',
          placeItems: 'center',
          width: 14,
          height: 14,
          border: 0,
          background: 'transparent',
          color: 'var(--lk-fg-4)',
          cursor: 'pointer',
          borderRadius: 3,
          flexShrink: 0,
        }}
      >
        <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
      </button>
    </div>
  );
}
