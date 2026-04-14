import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import './MarketplaceDashboard.css';

/**
 * Placeholder view shown while the marketplace integration layer is offline.
 *
 * The previous implementation talked to a `marketplace-client` server module
 * that has been removed. Until a new integration is wired up, render a
 * centred message instead of broken tRPC calls.
 */
export const MarketplaceDashboard: React.FC = () => {
  return (
    <div className="mp-dashboard mp-dashboard--placeholder">
      <div className="mp-empty">
        <Icon name="package" size={40} className="mp-empty__icon" />
        <Typography variant="title">Marketplace integration temporarily disabled</Typography>
        <Typography variant="body" color="surface-variant">
          The marketplace client is being rebuilt. Browsing and publishing will return once the new
          integration ships.
        </Typography>
      </div>
    </div>
  );
};
