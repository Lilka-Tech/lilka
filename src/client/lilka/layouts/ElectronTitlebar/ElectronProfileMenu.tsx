import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { OPEN_INBOX_MODAL_EVENT } from '@/client/lilka/lib/events';

type ProfileMenuAction = 'notifications' | AppMode | 'login' | 'logout';

function userInitials(name: string | undefined, email: string | undefined): string {
  const source = name?.trim() || email?.trim() || '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export interface ElectronProfileMenuProps {
  onNavigate: (mode: AppMode) => void;
}

export function ElectronProfileMenu({ onNavigate }: ElectronProfileMenuProps) {
  const navigate = useNavigate();
  const { isAuthenticated, user, logout } = useAuth();
  const displayName = user && 'name' in user ? user.name : undefined;
  const displayEmail = user && 'email' in user ? user.email : undefined;

  const items = [
    {
      action: 'notifications' as const,
      label: 'Notificações',
      icon: (
        <span className="lk-electron-titlebar__icon-wrap">
          <Icon name="Bell" size="sm" style={{ width: 14, height: 14 }} />
          <InboxBadge />
        </span>
      ),
    },
    ...PROFILE_MENU_SURFACE_ITEMS.map((item) => ({
      action: item.id,
      label: item.label,
      icon: <Icon name={item.icon} size="sm" style={{ width: 14, height: 14 }} />,
    })),
    ...(isAuthenticated
      ? [
          {
            action: 'logout' as const,
            label: 'Sair',
            icon: <Icon name="X" size="sm" style={{ width: 14, height: 14 }} />,
            separatorBefore: true,
            danger: true,
          },
        ]
      : [
          {
            action: 'login' as const,
            label: 'Entrar',
            icon: <Icon name="User" size="sm" style={{ width: 14, height: 14 }} />,
            separatorBefore: true,
          },
        ]),
  ];

  const onAction = async (action: ProfileMenuAction) => {
    if (action === 'login') {
      navigate('/login');
      return;
    }
    if (action === 'notifications') {
      window.dispatchEvent(new CustomEvent(OPEN_INBOX_MODAL_EVENT));
      return;
    }
    if (action === 'console' || action === 'marketplace') {
      onNavigate(action);
      return;
    }
    await logout();
    navigate('/login');
  };

  return (
    <ActionMenu
      ariaLabel="Menu de perfil"
      minWidth={220}
      items={items}
      onAction={onAction}
      trigger={(open, toggle) => (
        <Tooltip label={isAuthenticated ? (displayName ?? 'Conta') : 'Conta'}>
          <button
            type="button"
            className="lk-electron-titlebar__item lk-electron-titlebar__profile"
            aria-label="Menu de perfil"
            aria-haspopup="menu"
            aria-expanded={open}
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggle}
          >
            <span className="lk-electron-titlebar__profile-avatar" aria-hidden="true">
              {isAuthenticated ? userInitials(displayName, displayEmail) : <Icon name="User" size="sm" style={{ width: 14, height: 14 }} />}
            </span>
          </button>
        </Tooltip>
      )}
    />
  );
}
