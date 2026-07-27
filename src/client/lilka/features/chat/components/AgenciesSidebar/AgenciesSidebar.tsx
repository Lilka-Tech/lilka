import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { getAgencyStepCount, getAgencyWorkflowMeta } from '@/client/lilka/features/agencies/agencyPresentation';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

type AgencySidebarItem = Pick<AgencyResponse, 'id' | 'name' | 'description' | 'emoji' | 'steps'>;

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
  { id: 'all', label: 'Todas' },
  { id: 'configured', label: 'Com etapas' },
  { id: 'empty', label: 'Sem etapas' },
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
  if (hasFilters) return 'Nenhuma agência corresponde aos filtros.';
  if (variant === 'project') return 'Nenhuma agência vinculada a este projeto. Vincule workflows no Harness.';
  return 'Use o botão + no Workshop para criar o primeiro workflow.';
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
            placeholder="Buscar por nome ou descrição…"
            style={{ ...inputStyle, paddingLeft: 26, minHeight: 32, fontSize: 12 }}
            aria-label="Buscar agências"
          />
        </div>
      </div>

      <fieldset style={{ ...filterRowStyle, border: 'none', margin: 0, padding: '0 8px 6px' }} aria-label="Filtrar agências">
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
            emoji={agency.emoji}
            fallbackEmoji="🏢"
            fallbackIcon="Agency"
            showAvatar
            name={agency.name}
            typeLabel="Workflow"
            meta={getAgencyWorkflowMeta(agency)}
            active={agency.id === activeAgencyId}
            onClick={() => onSelectAgency(agency.id)}
          />
        ))}

        {isLoading && filtered.length === 0 && <div style={{ padding: 14, fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filtered.length === 0 && (
          <div style={{ padding: 14, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {emptyListMessage(variant, hasFilters)}
          </div>
        )}
      </div>
    </div>
  );
}
