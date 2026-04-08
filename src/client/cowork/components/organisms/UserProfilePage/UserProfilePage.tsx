import type React from 'react';
import { useAuth } from '@/client/shared/contexts/AuthContext';
import { trpc } from '@/client/shared/service';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import './UserProfilePage.css';

export const UserProfilePage: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const { data: profile } = trpc.userProfileRouter.queryProfile.useQuery();

  if (!isAuthenticated || !user) {
    return (
      <div className="profile-page">
        <div className="profile-page__empty">
          <Icon name="user" size={48} />
          <Typography variant="body">Not signed in</Typography>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-page">
      <div className="profile-page__header">
        {user.picture ? (
          <img src={user.picture} alt="" className="profile-page__avatar" />
        ) : (
          <div className="profile-page__avatar-placeholder">
            <Icon name="user" size={32} />
          </div>
        )}
        <div className="profile-page__info">
          <Typography variant="title">{user.name ?? 'User'}</Typography>
          <Typography variant="body" className="profile-page__email">
            {user.email ?? ''}
          </Typography>
        </div>
      </div>

      <div className="profile-page__section">
        <Typography variant="label" className="profile-page__section-title">
          Account
        </Typography>
        <div className="profile-page__field">
          <span className="profile-page__field-label">Provider</span>
          <span className="profile-page__field-value">
            {profile?.auth0Id?.split('|')[0] ?? 'Unknown'}
          </span>
        </div>
        <div className="profile-page__field">
          <span className="profile-page__field-label">Status</span>
          <span className="profile-page__field-value">
            {profile?.isLinked ? 'Linked' : 'Not linked'}
          </span>
        </div>
      </div>

      <div className="profile-page__section">
        <Typography variant="label" className="profile-page__section-title">
          Marketplace
        </Typography>
        <div className="profile-page__coming-soon">
          <Typography variant="body">Coming soon</Typography>
          <ul className="profile-page__future-list">
            <li>My Published Templates</li>
            <li>My Purchases</li>
            <li>Earnings</li>
          </ul>
        </div>
      </div>

      <div className="profile-page__footer">
        <button type="button" className="profile-page__sign-out" onClick={logout}>
          <Icon name="log-out" size={16} />
          Sign out
        </button>
      </div>
    </div>
  );
};
