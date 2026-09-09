import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { getAgencyStepCount, getAgencyWorkflowMeta } from '@/client/lilka/features/agencies/agencyPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

type AgencySidebarItem = Pick<AgencyResponse, 'id' | 'name' | 'description' | 'steps'>;

export type AgenciesSidebarVariant = 'workshop' | 'project';

export interface AgenciesSidebarProps {
  agencies: AgencySidebarItem[];
  activeAgencyId: string | null;
  onSelectAgency: (id: string) => void;
  onNewAgency?: () => void;
  isLoading?: boolean;
  variant?: AgenciesSidebarVariant;
}

type AgencyFilter = 'all' | 'configured' | 'empty';

const FILTER_OPTIONS: Array<{ id: AgencyFilter; label: string }> = [
  { id: 'all', label: uiText('components.all.8a3c34') },
  { id: 'configured', label: uiText('chat.with.steps.6dfba3') },
  { id: 'empty', label: uiText('agencies.no.steps.601e70') },
];

const filterRowStyle = {
  display: 'flex',
  flexWrap: 'wrap' as const,
  gap: 6,
  padding: '0 8px 6px',
};

function filterChipStyle(active: boolean) {
  return {
    height: 24,
    padding: '0 8px',
    borderRadius: 999,
    border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
    background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'var(--lk-ff)',
  };
}

function emptyListMessage(variant: AgenciesSidebarVariant, hasFilters: boolean): string {
  if (hasFilters) return uiText('chat.no.agencies.match.the.filters.ecd64c');
  if (variant === 'project') return uiText('chat.no.agencies.linked.to.this.project.link.workflows.in.e8bf6c');
  return uiText('chat.use.the.button.in.workshop.to.create.your.first.2ff4e5');
}

export function AgenciesSidebar({ agencies, activeAgencyId, onSelectAgency, isLoading, variant = 'workshop' }: AgenciesSidebarProps) {
  const [query, setQuery] = useState('');
  const [stepFilter, setStepFilter] = useState<AgencyFilter>('all');

  const sorted = useMemo(() => [...agencies].sort((a, b) => a.name.localeCompare(b.name)), [agencies]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sorted.filter((agency) => {
      const stepCount = getAgencyStepCount(agency);
      if (stepFilter === 'configured' && stepCount === 0) return false;
      if (stepFilter === 'empty' && stepCount > 0) return false;
      if (!q) return true;
      return agency.name.toLowerCase().includes(q) || (agency.description ?? '').toLowerCase().includes(q);
    });
  }, [sorted, query, stepFilter]);

  const hasFilters = Boolean(query.trim()) || stepFilter !== 'all';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ padding: '8px 8px 4px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={uiText('chat.search.by.name.or.description.e28084')}
            style={{ ...inputStyle, paddingLeft: 26, minHeight: 32, fontSize: 12 }}
            aria-label={uiText('chat.search.agencies.22abc6')}
          />
        </div>
      </div>

      <fieldset style={{ ...filterRowStyle, border: 'none', margin: 0, padding: '0 8px 6px' }} aria-label={uiText('chat.filter.agencies.367506')}>
        {FILTER_OPTIONS.map((option) => {
          const active = stepFilter === option.id;
          return (
            <button key={option.id} type="button" aria-pressed={active} onClick={() => setStepFilter(option.id)} style={filterChipStyle(active)}>
              {option.label}
            </button>
          );
        })}
      </fieldset>

      <div style={{ padding: '0 6px 6px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 0 }}>
        {filtered.map((agency) => (
          <EntityListItem
            key={agency.id}
            showAvatar={false}
            name={agency.name}
            typeLabel="Workflow"
            meta={getAgencyWorkflowMeta(agency)}
            active={agency.id === activeAgencyId}
            onClick={() => onSelectAgency(agency.id)}
          />
        ))}

        {isLoading && filtered.length === 0 && (
          <div style={{ padding: 14, fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>{uiText('components.loading.bca482')}</div>
        )}

        {!isLoading && filtered.length === 0 && (
          <div style={{ padding: 14, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {emptyListMessage(variant, hasFilters)}
          </div>
        )}
      </div>
    </div>
  );
}
