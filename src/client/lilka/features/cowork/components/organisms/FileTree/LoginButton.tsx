import { useAuth } from '@client/lilka/contexts/AuthContext';
import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';

export interface LoginButtonProps {
  onProfileClick?: () => void;
}

const BASE_CLASSES =
  'flex w-full items-center gap-2 rounded-[var(--radius-lg)] border-0 bg-transparent px-3 py-2 font-sans text-sm text-[var(--on-surface)] transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-container-high)]';

export const LoginButton: React.FC<LoginButtonProps> = ({ onProfileClick }) => {
  const { isAuthenticated, isLoading, user, isAuthEnabled, login } = useAuth();

  if (!isAuthEnabled) return null;

  if (isLoading) {
    return (
      <div className={`${BASE_CLASSES} pointer-events-none`}>
        <div className="h-5 w-full animate-pulse rounded-[var(--radius-lg)] bg-[var(--surface-container-high)]" />
      </div>
    );
  }

  if (isAuthenticated && user) {
    return (
      <button
        type="button"
        className={`${BASE_CLASSES} cursor-pointer`}
        onClick={onProfileClick}
        title={user.name ?? user.email ?? 'Profile'}
      >
        {user.picture ? (
          <img src={user.picture} alt="" className="h-6 w-6 rounded-full object-cover" />
        ) : (
          <Icon name="user" size={16} />
        )}
        <span className="overflow-hidden text-ellipsis whitespace-nowrap">
          {user.name ?? user.email ?? 'Profile'}
        </span>
      </button>
    );
  }

  return (
    <button type="button" className={`${BASE_CLASSES} cursor-pointer`} onClick={login}>
      <Icon name="user" size={16} />
      <span className="overflow-hidden text-ellipsis whitespace-nowrap">Sign in</span>
    </button>
  );
};
