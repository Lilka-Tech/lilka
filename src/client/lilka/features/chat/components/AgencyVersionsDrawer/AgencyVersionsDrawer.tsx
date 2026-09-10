import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';
import { t as uiText } from '@/client/lilka/i18n';
import { DrawerShell } from '../DrawerShell';

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface AgencyVersionsDrawerProps {
  agencyId: string;
  onClose: () => void;
}

/**
 * AgencyVersionsDrawer — right-side drawer wrapping the existing
 * `VersionsTab` component for viewing version history, diffs and reverts.
 *
 * Requirements: 2.5, 2.6
 */
export function AgencyVersionsDrawer({ agencyId, onClose }: AgencyVersionsDrawerProps) {
  return (
    <DrawerShell
      title={uiText('chat.version.history.c24e85')}
      icon="Git"
      ariaLabel={uiText('chat.agency.version.history.5100ad')}
      closeBackdropLabel={uiText('chat.close.version.history.5ebfc9')}
      onClose={onClose}
    >
      <div style={{ flex: 1, overflow: 'auto' }}>
        <VersionsTab agencyId={agencyId} />
      </div>
    </DrawerShell>
  );
}
