import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

export type AgencyConfigAction = 'config' | 'delete';

export interface AgencyConfigMenuProps {
  onAction: (action: AgencyConfigAction) => void;
}

const MENU_ITEMS: ActionMenuItem<AgencyConfigAction>[] = [
  { action: 'config', label: uiText('chat.edit.settings.868c92'), icon: <Icon name="Settings" size="sm" /> },
  { action: 'delete', label: uiText('chat.delete.8e7c13'), icon: <Icon name="Trash" size="sm" />, danger: true, separatorBefore: true },
];

export function AgencyConfigMenu({ onAction }: AgencyConfigMenuProps) {
  return (
    <ActionMenu
      items={MENU_ITEMS}
      onAction={onAction}
      ariaLabel={uiText('chat.agency.actions.efc7cb')}
      trigger={(open, toggle) => (
        <Button size="sm" aria-label={uiText('chat.agency.settings.82fd69')} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          {uiText('chat.settings.cfe85a')}
        </Button>
      )}
    />
  );
}
