import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { Text } from '@/client/lilka/components/ui/text';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './SubagentTopBar.module.css';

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
  isSubagent = false,
  userControlled = false,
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
  isSubagent?: boolean;
  userControlled?: boolean;
  locked: boolean;
  pending: boolean;
  onBack?: () => void;
  onToggleContext: (next: boolean) => void;
  siblings?: Array<{ id: string; title: string; generating: boolean; unread: boolean; isSubagent?: boolean; userControlled?: boolean }>;
  activeId?: string | null;
  onSelectSibling?: (id: string) => void;
  onCreateSibling?: () => void;
  creatingSibling?: boolean;
}) {
  const label = shared ? uiText('subagents.historyAccess.on') : uiText('subagents.historyAccess.off');
  const NewSideChat = '__new_side_chat__';
  const otherSiblings = (siblings ?? []).filter((sibling) => sibling.id !== activeId);
  const menuItems: ActionMenuItem<string>[] = [
    ...otherSiblings.map((sibling) => ({
      action: sibling.id,
      label: sibling.isSubagent ? `${sibling.title} (${uiText('subagents.badge')})` : sibling.title,
      icon: sibling.generating ? (
        <span role="img" aria-label={uiText('subagents.generating')} data-testid="subagent-generating-dot" className={styles.generatingDot} />
      ) : (
        <Icon name={sibling.isSubagent ? 'Agents' : 'Chat'} size="sm" className={styles.menuChatIcon} />
      ),
    })),
    ...(onCreateSibling
      ? [
          {
            action: NewSideChat,
            label: uiText('work.newSideChat'),
            icon: <Icon name="Plus" size="sm" className={styles.menuPlusIcon} />,
            separatorBefore: otherSiblings.length > 0,
            disabled: Boolean(creatingSibling),
          } as ActionMenuItem<string>,
        ]
      : []),
  ];
  const showSwitcher = menuItems.length > 0 && (onSelectSibling || onCreateSibling);

  return (
    <div data-testid="subagent-topbar" className={styles.topBar}>
      {onBack ? (
        <button type="button" onClick={onBack} aria-label={uiText('sideChats.backToList')} title={uiText('sideChats.backToList')} className={styles.iconButton}>
          <Icon name="ChevL" size="sm" className={styles.icon14} />
        </button>
      ) : null}

      <div className={styles.titleGroup}>
        <Text data-testid="subagent-title" title={title} as="span" size={12} weight={600} className={styles.title}>
          {title}
        </Text>
        {isSubagent ? (
          <span
            data-testid="subagent-origin-badge"
            className={userControlled ? `${styles.subagentBadge} ${styles.subagentBadgeControlled}` : styles.subagentBadge}
          >
            {userControlled ? uiText('subagents.userControlledBadge') : uiText('subagents.badge')}
          </span>
        ) : null}
      </div>
      {editableContext ? (
        <div
          data-testid="subagent-context-toggle"
          data-shared={shared ? 'true' : 'false'}
          title={locked ? uiText('sideChats.contextLocked') : uiText('sideChats.sendMainContext')}
          className={styles.contextToggle}
          style={{ color: locked ? 'var(--lk-fg-4)' : 'var(--lk-fg-2)' }}
        >
          <Icon name="Layers" size="sm" className={styles.layersIcon} style={{ color: shared && !locked ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
          <span className={styles.contextLabel}>{uiText('sideChats.sendMainContext')}</span>
          <span className={styles.toggleWrap}>
            <Toggle on={shared} disabled={locked || pending} ariaLabel={uiText('sideChats.sendMainContext')} onChange={(next) => onToggleContext(next)} />
          </span>
        </div>
      ) : (
        <Text
          data-testid="subagent-history-access"
          data-shared={shared ? 'true' : 'false'}
          as="span"
          size={11}
          tone="subtle"
          className={styles.historyAccess}
          title={label}
        >
          <Icon name="Layers" size="sm" className={styles.historyIcon} style={{ color: shared ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
          <span>{label}</span>
        </Text>
      )}

      {showSwitcher ? (
        <ActionMenu<string>
          ariaLabel={uiText('sideChats.switch')}
          minWidth={220}
          items={menuItems}
          onAction={(action) => {
            if (action === NewSideChat) onCreateSibling?.();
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
              className={styles.iconButton}
            >
              <Icon name="Chev" size="sm" className={styles.icon14} />
            </button>
          )}
        />
      ) : null}
    </div>
  );
}
