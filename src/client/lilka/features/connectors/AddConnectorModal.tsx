import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getProviderLabel, ProviderIcon } from './ProviderIcon';

export interface ProviderInfo {
  slug: string;
  category: string;
  authMethod: string;
}

interface AddConnectorModalProps {
  open: boolean;
  onClose: () => void;
  onConnect: (slug: string, browseSessionId?: string) => void;
  providers: ProviderInfo[];
  browseSessions?: Array<{ id: string; name: string; status: string }>;
}

const V1_SLUGS = new Set(['notion', 'gmail', 'slack', 'whatsapp', 'outlook', 'teams', 'trello', 'jira', 'asana']);

/* ── Styles ──────────────────────────────────────────────────── */

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 200,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(0, 0, 0, 0.55)',
};

const modalStyle: CSSProperties = {
  width: '100%',
  maxWidth: 520,
  maxHeight: 'calc(100vh - 80px)',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const closeBtnStyle: CSSProperties = {
  width: 24,
  height: 24,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'transparent',
  border: 'none',
  borderRadius: 'var(--lk-r-sm)',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
};

const bodyStyle: CSSProperties = {
  padding: 16,
  overflowY: 'auto',
};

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

const selectStyle: CSSProperties = {
  width: '100%',
  height: 28,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 11,
  padding: '0 7px',
};

export function AddConnectorModal({ open, onClose, onConnect, providers, browseSessions = [] }: AddConnectorModalProps) {
  const [selectedBrowseSessionId, setSelectedBrowseSessionId] = useState('');
  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  if (!open) return null;

  // Sort: available first, then future
  const sorted = [...providers].sort((a, b) => {
    const aAvail = V1_SLUGS.has(a.slug) ? 0 : 1;
    const bAvail = V1_SLUGS.has(b.slug) ? 0 : 1;
    return aAvail - bAvail;
  });

  return (
    <div
      style={overlayStyle}
      onClick={handleOverlayClick}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Adicionar Conector"
    >
      <div style={modalStyle}>
        <div style={headerStyle}>
          <span style={titleStyle}>Adicionar Conector</span>
          <button type="button" style={closeBtnStyle} onClick={onClose} aria-label="Fechar">
            <Icon name="X" size="sm" />
          </button>
        </div>

        <div style={bodyStyle}>
          <div style={gridStyle}>
            {sorted.map((p) => {
              const available = V1_SLUGS.has(p.slug);
              const normalizedAuthMethod = p.authMethod.toLowerCase();
              const usesBrowser = normalizedAuthMethod === 'browser' || normalizedAuthMethod === 'browser_session';
              const disabled = !available || (usesBrowser && !selectedBrowseSessionId);
              return (
                <div key={p.slug} style={disabled ? cardDisabledStyle : cardBaseStyle}>
                  <ProviderIcon slug={p.slug} size="md" />
                  <div style={cardTextStyle}>
                    <span style={cardNameStyle}>{getProviderLabel(p.slug)}</span>
                    <span style={cardMetaStyle}>{p.category}</span>
                    {usesBrowser && (
                      <select value={selectedBrowseSessionId} onChange={(event) => setSelectedBrowseSessionId(event.target.value)} style={selectStyle}>
                        <option value="">Sessão browse</option>
                        {browseSessions.map((session) => (
                          <option key={session.id} value={session.id}>
                            {session.name} ({session.status})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {available ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                      <span style={authBadgeStyle}>{p.authMethod}</span>
                      <button
                        type="button"
                        style={connectButtonStyle}
                        disabled={disabled}
                        onClick={() => onConnect(p.slug, usesBrowser ? selectedBrowseSessionId : undefined)}
                      >
                        Conectar
                      </button>
                    </div>
                  ) : (
                    <span style={soonBadgeStyle}>Em breve</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
