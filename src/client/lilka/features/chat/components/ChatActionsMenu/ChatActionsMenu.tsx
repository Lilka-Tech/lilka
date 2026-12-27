import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';
import styles from './ChatActionsMenu.module.css';

export type ChatAction = 'share' | 'manage-agent' | 'rename' | 'settle' | 'unsettle' | 'copy-id' | 'delete' | 'export-json' | 'export-md' | 'inspect';

export interface ChatActionsMenuProps {
  onAction: (action: ChatAction) => void;
  canManageAgent?: boolean;
  canInspect?: boolean;
}

const BASE_MENU_ITEMS: ActionMenuItem<ChatAction>[] = [
  { action: 'export-json', label: uiText('chat.export.json.0a6bd2') },
  { action: 'export-md', label: uiText('chat.export.markdown.1cb7fb') },
];

/**
 * ChatActionsMenu — shared kebab items for conversation-scoped actions. Rendered
 * from the active conversation row in `ChatSidebar` (not the chat header).
 * Share/rename/delete stay on every row; export/manage-agent/inspect
 * appear only for the active conversation.
 */
export function ChatActionsMenu({ onAction, canManageAgent = false, canInspect = false }: ChatActionsMenuProps) {
  const items: ActionMenuItem<ChatAction>[] = [
    ...(canManageAgent
      ? [
          {
            action: 'manage-agent' as const,
            label: uiText('chat.manage.agent.ee8005'),
          },
        ]
      : []),
    ...(canInspect
      ? [
          {
            action: 'inspect' as const,
            label: uiText('components.view.activity.79b4df'),
          },
        ]
      : []),
    ...BASE_MENU_ITEMS,
  ];

  return (
    <ActionMenu
      items={items}
      onAction={onAction}
      ariaLabel={uiText('chat.conversation.actions.18fbf9')}
      trigger={(open, toggle) => (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={uiText('chat.more.actions.d52646')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
          className={styles.iconButton}
        >
          <Icon name="Dots" size="sm" />
        </Button>
      )}
    />
  );
}
