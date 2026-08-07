import type { CSSProperties } from 'react';
import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

interface AgencyVersionsSectionProps {
  agencyId: string;
}

/**
 * Agency Versions section. Wraps existing VersionsTab for version history.
 */
export function AgencyVersionsSection({ agencyId }: AgencyVersionsSectionProps) {
  return (
    <div style={rootStyle}>
      <VersionsTab agencyId={agencyId} />
    </div>
  );
}
