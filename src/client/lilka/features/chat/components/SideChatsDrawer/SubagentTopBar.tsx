import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { t as uiText } from '@/client/lilka/i18n';

/** Top bar for a side chat: a back-to-list action, a dropdown to switch between
 * the parent's other subagents/side chats (with a per-item "generating" dot and a
 * "new side chat" action), plus a "send main chat context" selector. The selector
 * is interactive only for user-created side chats (`editableContext`) and is locked
 * once the chat has its first message. Agent subagents pass `editableContext=false`
 * and only see the read-only indicator. */
export function SubagentTopBar({
  title,
  shared,
  editableContext,
  locked,
  pending,
  onBack,
  onToggleContext,
  siblings,
  activeId,
  onSelectSibling,
  onCreateSibling,
  creatingSibling,
}: {
  title: string;
  shared: boolean;
  editableContext: boolean;
  locked: boolean;
  pending: boolean;
  onBack?: () => void;
  onToggleContext: (next: boolean) => void;
  siblings?: Array<{ id: string; title: string; generating: boolean; unread: boolean }>;
  activeId?: string | null;
  onSelectSibling?: (id: string) => void;
  onCreateSibling?: () => void;
  creatingSibling?: boolean;
}) {
  const label = shared ? uiText('subagents.historyAccess.on') : uiText('subagents.historyAccess.off');
  const NEW_SIDE_CHAT = '__new_side_chat__';
  const otherSiblings = (siblings ?? []).filter((sibling) => sibling.id !== activeId);
  const menuItems: ActionMenuItem<string>[] = [
    ...otherSiblings.map((sibling) => ({
      action: sibling.id,
      label: sibling.title,
      icon: sibling.generating ? (
        <span role="img" aria-label={uiText('subagents.generating')} data-testid="subagent-generating-dot" style={generatingDotStyle} />
      ) : (
        <Icon name="Chat" size="sm" style={{ width: 13, height: 13, color: 'var(--lk-fg-4)' }} />
      ),
    })),
    ...(onCreateSibling
      ? [
          {
            action: NEW_SIDE_CHAT,
            label: uiText('work.newSideChat'),
            icon: <Icon name="Plus" size="sm" style={{ width: 13, height: 13 }} />,
            separatorBefore: otherSiblings.length > 0,
            disabled: Boolean(creatingSibling),
          } as ActionMenuItem<string>,
        ]
      : []),
  ];
  const showSwitcher = menuItems.length > 0 && (onSelectSibling || onCreateSibling);

  return (
    <div
      data-testid="subagent-topbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 10px',
        borderBottom: '1px solid var(--lk-border)',
        flexShrink: 0,
        minHeight: 34,
      }}
    >
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label={uiText('sideChats.backToList')}
          title={uiText('sideChats.backToList')}
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 26,
            height: 26,
            flexShrink: 0,
            padding: 0,
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg-2)',
            cursor: 'pointer',
          }}
        >
          <Icon name="ChevL" size="sm" style={{ width: 14, height: 14 }} />
        </button>
      ) : null}

      <span data-testid="subagent-title" title={title} style={{ minWidth: 0, maxWidth: '48%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: 12 }}>
        {title}
      </span>
      {editableContext ? (
        <div
          data-testid="subagent-context-toggle"
          data-shared={shared ? 'true' : 'false'}
          title={locked ? uiText('sideChats.contextLocked') : uiText('sideChats.sendMainContext')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: locked ? 'var(--lk-fg-4)' : 'var(--lk-fg-2)',
            fontSize: 11.5,
          }}
        >
          <Icon
            name="Layers"
            size="sm"
            style={{ width: 13, height: 13, flexShrink: 0, color: shared && !locked ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
          />
          <span>{uiText('sideChats.sendMainContext')}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', margin: '-10px -8px', flexShrink: 0 }}>
            <Toggle
              on={shared}
              disabled={locked || pending}
              ariaLabel={uiText('sideChats.sendMainContext')}
              onChange={(next) => onToggleContext(next)}
            />
          </span>
        </div>
      ) : (
        <span
          data-testid="subagent-history-access"
          data-shared={shared ? 'true' : 'false'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--lk-fg-4)', fontSize: 11 }}
          title={label}
        >
          <Icon name="Layers" size="sm" style={{ width: 11, height: 11, flexShrink: 0, color: shared ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
          <span>{label}</span>
        </span>
      )}

      <div style={{ flex: 1 }} />

      {showSwitcher ? (
        <ActionMenu<string>
          ariaLabel={uiText('sideChats.switch')}
          minWidth={220}
          items={menuItems}
          onAction={(action) => {
            if (action === NEW_SIDE_CHAT) onCreateSibling?.();
            else onSelectSibling?.(action);
          }}
          trigger={(open, toggle) => (
            <button
              type="button"
              aria-label={uiText('sideChats.switch')}
              title={uiText('sideChats.switch')}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={toggle}
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 26,
                height: 26,
                flexShrink: 0,
                padding: 0,
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg-2)',
                cursor: 'pointer',
              }}
            >
              <Icon name="Chev" size="sm" style={{ width: 14, height: 14 }} />
            </button>
          )}
        />
      ) : null}
    </div>
  );
}

const generatingDotStyle: CSSProperties = {
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: 'var(--lk-accent)',
  flexShrink: 0,
};

