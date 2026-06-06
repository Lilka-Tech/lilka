import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

export type AgencyConfigAction = 'config' | 'delete';

export interface AgencyConfigMenuProps {
  onAction: (action: AgencyConfigAction) => void;
}

const MENU_ITEMS: ActionMenuItem<AgencyConfigAction>[] = [
  { action: 'config', label: 'Editar configuração', icon: <Icon name="Settings" size="sm" /> },
  { action: 'delete', label: 'Excluir', icon: <Icon name="Trash" size="sm" />, danger: true, separatorBefore: true },
];

export function AgencyConfigMenu({ onAction }: AgencyConfigMenuProps) {
  return (
    <ActionMenu
      items={MENU_ITEMS}
      onAction={onAction}
      ariaLabel="Ações da agência"
      trigger={(open, toggle) => (
        <Button size="sm" aria-label="Configuração da agência" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          Configuração
        </Button>
      )}
    />
  );
}
