import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

export type ChatAction = 'share' | 'manage-agent' | 'rename' | 'delete' | 'export-json' | 'export-md' | 'inspect';

export interface ChatActionsMenuProps {
  onAction: (action: ChatAction) => void;
  canManageAgent?: boolean;
  canInspect?: boolean;
}

const BASE_MENU_ITEMS: ActionMenuItem<ChatAction>[] = [
  { action: 'export-json', label: 'Exportar JSON' },
  { action: 'export-md', label: 'Exportar markdown' },
];

/**
 * ChatActionsMenu — kebab menu at the chat header. Only exposes actions that
 * require data scoped to the *active* conversation (export needs the loaded
 * messages; manage-agent needs the resolved agent record). Share/rename/
 * delete moved to each conversation's row in `ChatSidebar` (03.5), since
 * those only need the conversation id/title and now work for any conversation,
 * not just the active one.
 */
export function ChatActionsMenu({ onAction, canManageAgent = false, canInspect = false }: ChatActionsMenuProps) {
  const items: ActionMenuItem<ChatAction>[] = [
    ...(canManageAgent ? [{ action: 'manage-agent' as const, label: 'Gerenciar agente' }] : []),
    ...(canInspect ? [{ action: 'inspect' as const, label: 'Inspecionar conversa' }] : []),
    ...BASE_MENU_ITEMS,
  ];

  return (
    <ActionMenu
      items={items}
      onAction={onAction}
      ariaLabel="Ações da conversa"
      trigger={(open, toggle) => (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label="Mais ações"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
          style={{ minWidth: 44, minHeight: 44 }}
        >
          <Icon name="Dots" size="sm" />
        </Button>
      )}
    />
  );
}
