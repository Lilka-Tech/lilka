import type { CSSProperties } from 'react';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import { getProviderLabel, ProviderIcon } from './ProviderIcon';

export interface ProviderInfo {
  slug: string;
  category: string;
  authMethod: string;
}

interface AddConnectorModalProps {
  open: boolean;
  onClose: () => void;
  onConnect: (slug: string) => void;
  providers: ProviderInfo[];
}

const V1_SLUGS = new Set(['notion', 'gmail', 'slack', 'outlook', 'teams', 'trello', 'jira', 'asana']);

/* ── Styles ──────────────────────────────────────────────────── */

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 12,
};

const cardBaseStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: 12,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md)',
  cursor: 'pointer',
  transition: 'border-color 120ms',
};

const cardDisabledStyle: CSSProperties = {
  ...cardBaseStyle,
  opacity: 0.5,
  cursor: 'default',
};

const cardTextStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const cardNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 500,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const cardMetaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.3,
};

const badgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 500,
  padding: '1px 6px',
  borderRadius: 'var(--lk-r-sm)',
  lineHeight: 1.4,
  flexShrink: 0,
};

const authBadgeStyle: CSSProperties = {
  ...badgeStyle,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const connectButtonStyle: CSSProperties = {
  height: 26,
  padding: '0 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 11,
  cursor: 'pointer',
};

const soonBadgeStyle: CSSProperties = {
  ...badgeStyle,
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-4)',
};

export function AddConnectorModal({ open, onClose, onConnect, providers }: AddConnectorModalProps) {
  // Sort: available first, then future
  const sorted = [...providers].sort((a, b) => {
    const aAvail = V1_SLUGS.has(a.slug) ? 0 : 1;
    const bAvail = V1_SLUGS.has(b.slug) ? 0 : 1;
    return aAvail - bAvail;
  });

  return (
    <Dialog open={open} onClose={onClose} title={uiText('connectors.add.connector.ce5a2d')} size="md">
      <div style={gridStyle}>
        {sorted.map((p) => {
          const available = V1_SLUGS.has(p.slug);
          const disabled = !available;
          return (
            <div key={p.slug} style={disabled ? cardDisabledStyle : cardBaseStyle}>
              <ProviderIcon slug={p.slug} size="md" />
              <div style={cardTextStyle}>
                <span style={cardNameStyle}>{getProviderLabel(p.slug)}</span>
                <span style={cardMetaStyle}>{p.category}</span>
              </div>
              {available ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    gap: 6,
                  }}
                >
                  <span style={authBadgeStyle}>{p.authMethod}</span>
                  <button
                    type="button"
                    aria-label={uiText('harness.implementation.connect', {
                      name: getProviderLabel(p.slug),
                    })}
                    style={connectButtonStyle}
                    disabled={disabled}
                    onClick={() => onConnect(p.slug)}
                  >
                    {uiText('connectors.connect.7765ef')}
                  </button>
                </div>
              ) : (
                <span style={soonBadgeStyle}>{uiText('components.coming.soon.0f6dfc')}</span>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
