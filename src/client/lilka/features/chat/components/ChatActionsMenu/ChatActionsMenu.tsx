import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

export type ChatAction = 'rename' | 'delete' | 'export-json' | 'export-md';

export interface ChatActionsMenuProps {
  onAction: (action: ChatAction) => void;
}

const MENU_ITEMS: ActionMenuItem<ChatAction>[] = [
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
export function ChatActionsMenu({ onAction }: ChatActionsMenuProps) {
  return (
    <ActionMenu
      items={MENU_ITEMS}
      onAction={onAction}
      trigger={(open, toggle) => (
        <Button variant="ghost" size="sm" iconOnly aria-label="Mais ações" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          <Icon name="Dots" size="sm" />
        </Button>
      )}
    />
  );
}
