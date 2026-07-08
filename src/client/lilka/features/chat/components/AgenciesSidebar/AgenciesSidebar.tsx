import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { getAgencyWorkflowMeta } from '@/client/lilka/features/agencies/agencyPresentation';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

type AgencySidebarItem = Pick<AgencyResponse, 'id' | 'name' | 'description' | 'emoji' | 'steps'>;

export interface AgenciesSidebarProps {
  agencies: AgencySidebarItem[];
  activeAgencyId: string | null;
  onSelectAgency: (id: string) => void;
  onNewAgency: () => void;
  isLoading?: boolean;
}

export function AgenciesSidebar({ agencies, activeAgencyId, onSelectAgency, isLoading }: AgenciesSidebarProps) {
  const [query, setQuery] = useState('');

  const sorted = useMemo(() => [...agencies].sort((a, b) => a.name.localeCompare(b.name)), [agencies]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q));
  }, [sorted, query]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ padding: '8px 8px 4px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar agências…"
            style={{ ...inputStyle, paddingLeft: 26, minHeight: 32, fontSize: 12 }}
            aria-label="Buscar agências"
          />
        </div>
      </div>

      <div style={{ padding: '4px 6px 6px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 0 }}>
        <div
          style={{
            padding: '6px 8px 4px',
            fontSize: 10,
            fontWeight: 650,
            color: 'var(--lk-fg-3)',
            letterSpacing: 0.2,
          }}
        >
          Workflows de orquestração
        </div>
        {filtered.map((agency) => (
          <EntityListItem
            key={agency.id}
            emoji={agency.emoji}
            fallbackEmoji="🏢"
            fallbackIcon="Agency"
            showAvatar={false}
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
            {query ? 'Nenhuma agência corresponde à busca.' : 'Use Nova agência para criar o primeiro workflow.'}
          </div>
        )}
      </div>
    </div>
  );
}
