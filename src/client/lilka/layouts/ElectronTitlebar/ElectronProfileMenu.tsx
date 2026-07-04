import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { useApiConnection } from '@/client/lilka/features/account/useApiConnection';
import { useAuth } from '@/client/lilka/contexts/AuthContext';

type ProfileMenuAction = 'login' | 'preferences' | 'api' | 'logout';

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
  const { isAuthenticated, user, logout } = useAuth();
  const { isConnected } = useApiConnection();

  const displayName = user && 'name' in user ? user.name : undefined;
  const displayEmail = user && 'email' in user ? user.email : undefined;

  const items = isAuthenticated
    ? [
        {
          action: 'preferences' as const,
          label: 'Preferências',
          icon: <Icon name="Settings" size="sm" style={{ width: 14, height: 14 }} />,
        },
        {
          action: 'api' as const,
          label: isConnected ? 'Conta da API · conectada' : 'Conta da API · desconectada',
          icon: <Icon name="Market" size="sm" style={{ width: 14, height: 14 }} />,
        },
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
        },
        {
          action: 'preferences' as const,
          label: 'Preferências',
          icon: <Icon name="Settings" size="sm" style={{ width: 14, height: 14 }} />,
        },
        {
          action: 'api' as const,
          label: 'Conta da API',
          icon: <Icon name="Market" size="sm" style={{ width: 14, height: 14 }} />,
        },
      ];

  const onAction = async (action: ProfileMenuAction) => {
    if (action === 'login') {
      navigate('/login');
      return;
    }
    if (action === 'preferences') {
      navigate('/account/preferences');
      return;
    }
    if (action === 'api') {
      navigate('/account/api');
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
        <Tooltip label={isAuthenticated ? displayName ?? 'Conta' : 'Entrar ou configurar conta'}>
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
            {!isConnected && isAuthenticated && <span className="lk-electron-titlebar__profile-dot" aria-hidden="true" />}
          </button>
        </Tooltip>
      )}
    />
  );
}
