import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';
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
      title="Histórico de versões"
      icon="Git"
      ariaLabel="Histórico de versões da agência"
      closeBackdropLabel="Fechar histórico de versões"
      onClose={onClose}
    >
      <div style={{ flex: 1, overflow: 'auto' }}>
        <VersionsTab agencyId={agencyId} />
      </div>
    </DrawerShell>
  );
}
