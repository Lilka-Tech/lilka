import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 900,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const metricRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

const metricPillStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: 600,
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  color: 'var(--lk-fg-3)',
};

const quickLinksStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 8,
};

const quickLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
  width: '100%',
};

interface AgencyOverviewSectionProps {
  agency: AgencyResponse;
  onNavigate: (section: string) => void;
}

export function AgencyOverviewSection({ agency, onNavigate }: AgencyOverviewSectionProps) {
  const steps = (agency as AgencyResponse & { steps?: unknown[] }).steps ?? [];

  return (
    <div style={rootStyle}>
      {/* Summary card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>Resumo</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Split" size="sm" /> {steps.length} passos
            </span>
            <span style={metricPillStyle}>
              <Icon name="Agency" size="sm" /> Agência
            </span>
          </div>
          {agency.description && <p style={{ fontSize: 12, color: 'var(--lk-fg-3)', margin: 0, lineHeight: 1.5 }}>{agency.description}</p>}
        </div>
      </div>

      {/* Quick links */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>Atalhos</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={quickLinksStyle}>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('flow')}>
              <Icon name="Split" size="sm" /> Editar fluxo
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('participants')}>
              <Icon name="Agents" size="sm" /> Ver participantes
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('executions')}>
              <Icon name="Play" size="sm" /> Ver execuções
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('versions')}>
              <Icon name="Clock" size="sm" /> Ver versões
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
