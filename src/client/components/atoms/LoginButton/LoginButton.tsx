import type React from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import { Icon } from '../Icon/Icon';
import './LoginButton.css';

export const LoginButton: React.FC = () => {
  const { isAuthenticated, isLoading, user, isAuthEnabled, login } = useAuth();
  const { setActivePanel } = usePanel();

  if (!isAuthEnabled) return null;

  if (isLoading) {
    return (
      <div className="login-button login-button--loading">
        <div className="login-button__skeleton" />
      </div>
    );
  }

  if (isAuthenticated && user) {
    return (
      <button
        type="button"
        className="login-button login-button--authenticated"
        onClick={() => setActivePanel('USER_PROFILE')}
        title={user.name ?? user.email ?? 'Profile'}
      >
        {user.picture ? (
          <img src={user.picture} alt="" className="login-button__avatar" />
        ) : (
          <Icon name="user" size={16} />
        )}
        <span className="login-button__name">
          {user.name ?? user.email ?? 'Profile'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className="login-button login-button--unauthenticated"
      onClick={login}
    >
      <Icon name="user" size={16} />
      <span className="login-button__name">Sign in</span>
    </button>
  );
};
