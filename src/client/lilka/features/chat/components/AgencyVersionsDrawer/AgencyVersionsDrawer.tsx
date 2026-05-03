import type { CSSProperties } from 'react';
import { useEffect } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface AgencyVersionsDrawerProps {
  agencyId: string;
  onClose: () => void;
}

/* ------------------------------------------------------------------ */
/*  Styles (same drawer pattern as AgencyConfigDrawer / JsonDrawer)    */
/* ------------------------------------------------------------------ */

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 60,
};

const panelStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

/**
 * AgencyVersionsDrawer — right-side drawer wrapping the existing
 * `VersionsTab` component for viewing version history, diffs and reverts.
 *
 * Requirements: 2.5, 2.6
 */
export function AgencyVersionsDrawer({ agencyId, onClose }: AgencyVersionsDrawerProps) {
  /* Close on Escape */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar versões" onClick={onClose} style={backdropButtonStyle} />
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label="Versões da agência">
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Git" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>Versões</div>
          <div style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: 'auto' }}>
          <VersionsTab agencyId={agencyId} />
        </div>
      </div>
    </div>
  );
}
