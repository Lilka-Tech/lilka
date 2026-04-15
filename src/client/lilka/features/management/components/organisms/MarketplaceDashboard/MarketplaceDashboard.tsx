import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';

/**
 * Placeholder view shown while the marketplace integration layer is offline.
 *
 * The previous implementation talked to a `marketplace-client` server module
 * that has been removed. Until a new integration is wired up, render a
 * centred message instead of broken tRPC calls.
 */
export const MarketplaceDashboard: React.FC = () => {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-[var(--spacing-5)] overflow-y-auto px-[var(--spacing-8)] py-[var(--spacing-6)]">
      <div className="flex flex-col items-center justify-center gap-[var(--spacing-3)] px-[var(--spacing-4)] py-[var(--spacing-10)] text-center">
        <Icon name="package" size={40} className="text-[var(--on-surface-variant)] opacity-40" />
        <Typography variant="title">Marketplace integration temporarily disabled</Typography>
        <Typography variant="body" color="surface-variant">
          The marketplace client is being rebuilt. Browsing and publishing will return once the new
          integration ships.
        </Typography>
      </div>
    </div>
  );
};
