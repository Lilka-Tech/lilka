import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { appModePath } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';

type ProfileMenuAction = 'login' | 'notifications' | 'toggle-low-memory' | 'logout';

function userInitials(name: string | undefined, email: string | undefined): string {
  const source = name?.trim() || email?.trim() || '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function ElectronProfileMenu() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const { isAuthenticated, user, logout } = useAuth();
  const { preferences, updatePreferences } = useWorkspacePreferences();

  const displayName = user && 'name' in user ? user.name : undefined;
  const displayEmail = user && 'email' in user ? user.email : undefined;

  const items = [
    {
      action: 'toggle-low-memory' as const,
      label: preferences.lowMemoryMode ? 'Desativar modo de baixo consumo' : 'Ativar modo de baixo consumo',
      icon: <Icon name={preferences.lowMemoryMode ? 'Check' : 'Activity'} size="sm" style={{ width: 14, height: 14 }} />,
    },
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
      setMode('inbox');
      navigate(appModePath('inbox'));
      return;
    }
    if (action === 'toggle-low-memory') {
      updatePreferences({ lowMemoryMode: !preferences.lowMemoryMode });
      return;
    }
    await logout();
    navigate('/login');
  };

  return (
    <ActionMenu
      ariaLabel="Menu de perfil"
      minWidth={200}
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
