import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';

export interface ProjectAgenciesSidebarAgency {
  id: string;
  name: string;
}

export interface ProjectAgenciesSidebarProps {
  agencies: ProjectAgenciesSidebarAgency[];
  activeAgencyId: string | null;
  onSelectAgency: (agencyId: string) => void;
}

const listStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: '10px 12px 16px',
  minHeight: 0,
};

const itemStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 14,
  fontWeight: 550,
  lineHeight: 1.35,
  padding: '11px 14px',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const activeItemStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  borderColor: 'var(--lk-border)',
  color: 'var(--lk-fg)',
  boxShadow: 'var(--lk-sh-1)',
  fontWeight: 650,
};

export function ProjectAgenciesSidebar({ agencies, activeAgencyId, onSelectAgency }: ProjectAgenciesSidebarProps) {
  if (agencies.length === 0) {
    return (
      <div style={{ ...listStyle, color: 'var(--lk-fg-3)', fontSize: 12.5, lineHeight: 1.45 }}>
        {uiText('projects.no.agencies.linked.to.this.project.1a80c9')}
      </div>
    );
  }

  return (
    <nav style={listStyle} aria-label={uiText('projects.project.agencies.757643')}>
      {agencies.map((agency) => {
        const isActive = agency.id === activeAgencyId;
        return (
          <button
            key={agency.id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            title={agency.name}
            onClick={() => onSelectAgency(agency.id)}
            style={{ ...itemStyle, ...(isActive ? activeItemStyle : {}) }}
          >
            {agency.name}
          </button>
        );
      })}
    </nav>
  );
}
