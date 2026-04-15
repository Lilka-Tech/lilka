import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { trpc } from '@/client/lilka/service';

const FIELD_CLASS =
  'flex justify-between border-b border-[var(--outline-variant)] py-[var(--spacing-2)]';
const FIELD_LABEL_CLASS = 'text-[length:var(--text-sm)] text-[var(--on-surface-variant)]';
const FIELD_VALUE_CLASS = 'text-[length:var(--text-sm)]';

export const UserProfilePage: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const { data: profile } = trpc.userProfileRouter.queryProfile.useQuery();

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-[600px] p-[var(--spacing-6)]">
        <div className="flex min-h-[300px] flex-col items-center justify-center gap-[var(--spacing-4)] text-[var(--on-surface-variant)]">
          <Icon name="user" size={48} />
          <Typography variant="body">Not signed in</Typography>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[600px] p-[var(--spacing-6)]">
      <div className="mb-[var(--spacing-8)] flex items-center gap-[var(--spacing-4)]">
        {user.picture ? (
          <img src={user.picture} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-container-high text-[var(--on-surface-variant)]">
            <Icon name="user" size={32} />
          </div>
        )}
        <div>
          <Typography variant="title">{user.name ?? 'User'}</Typography>
          <Typography variant="body" className="text-[var(--on-surface-variant)]">
            {user.email ?? ''}
          </Typography>
        </div>
      </div>

      <div className="mb-[var(--spacing-6)]">
        <Typography variant="label" className="mb-[var(--spacing-3)]">
          Account
        </Typography>
        <div className={FIELD_CLASS}>
          <span className={FIELD_LABEL_CLASS}>Provider</span>
          <span className={FIELD_VALUE_CLASS}>
            {profile?.auth0Id?.split('|')[0] ?? 'Unknown'}
          </span>
        </div>
        <div className={FIELD_CLASS}>
          <span className={FIELD_LABEL_CLASS}>Status</span>
          <span className={FIELD_VALUE_CLASS}>
            {profile?.isLinked ? 'Linked' : 'Not linked'}
          </span>
        </div>
      </div>

      <div className="mb-[var(--spacing-6)]">
        <Typography variant="label" className="mb-[var(--spacing-3)]">
          Marketplace
        </Typography>
        <div className="text-[length:var(--text-sm)] text-[var(--on-surface-variant)]">
          <ul className="mt-[var(--spacing-2)] list-disc pl-[var(--spacing-4)]">
            <li className="py-[var(--spacing-1)]">My Published Templates</li>
            <li className="py-[var(--spacing-1)]">My Purchases</li>
            <li className="py-[var(--spacing-1)]">Earnings</li>
          </ul>
        </div>
      </div>

      <div className="mt-[var(--spacing-8)]">
        <button
          type="button"
          className="flex cursor-pointer items-center gap-[var(--spacing-2)] rounded-[var(--radius-lg)] border border-[var(--error)] bg-transparent px-[var(--spacing-4)] py-[var(--spacing-2)] font-[var(--font-family-base)] text-[length:var(--text-sm)] text-[var(--error)] transition-colors duration-[var(--transition-base)] hover:bg-[rgba(244,135,113,0.1)]"
          onClick={logout}
        >
          <Icon name="log-out" size={16} />
          Sign out
        </button>
      </div>
    </div>
  );
};
