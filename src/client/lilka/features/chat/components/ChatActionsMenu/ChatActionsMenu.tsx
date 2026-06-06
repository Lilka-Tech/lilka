import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

export type ChatAction = 'share' | 'manage-agent' | 'rename' | 'delete' | 'export-json' | 'export-md';

export interface ChatActionsMenuProps {
  onAction: (action: ChatAction) => void;
  canManageAgent?: boolean;
}

const BASE_MENU_ITEMS: ActionMenuItem<ChatAction>[] = [
  { action: 'share', label: 'Compartilhar conversa' },
  { action: 'rename', label: 'Renomear conversa' },
  { action: 'export-json', label: 'Exportar JSON' },
  { action: 'export-md', label: 'Exportar markdown' },
  { action: 'delete', label: 'Deletar conversa', danger: true, separatorBefore: true },
];

/**
 * ChatActionsMenu — kebab menu at the chat header. Exposes Rename, Delete and
 * Export (JSON/markdown). Rename/Delete are wired in `ChatPage`; exports are
 * local synthesis (download as blob).
 */
export function ChatActionsMenu({ onAction, canManageAgent = false }: ChatActionsMenuProps) {
  const items: ActionMenuItem<ChatAction>[] = canManageAgent ? [{ action: 'manage-agent', label: 'Gerenciar agente' }, ...BASE_MENU_ITEMS] : BASE_MENU_ITEMS;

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
