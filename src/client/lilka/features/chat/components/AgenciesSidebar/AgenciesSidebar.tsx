import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';

type AgencySidebarItem = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
};

export interface AgenciesSidebarProps {
  agencies: AgencySidebarItem[];
  activeAgencyId: string | null;
  onSelectAgency: (id: string) => void;
  onNewAgency: () => void;
  isLoading?: boolean;
}

export function AgenciesSidebar({ agencies, activeAgencyId, onSelectAgency, onNewAgency, isLoading }: AgenciesSidebarProps) {
  const [query, setQuery] = useState('');

  const sorted = useMemo(() => [...agencies].sort((a, b) => a.name.localeCompare(b.name)), [agencies]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q));
  }, [sorted, query]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {/* Search input */}
      <div style={{ padding: '10px 10px 6px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar agências…"
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label="Buscar agências"
          />
        </div>
      </div>

      {/* New agency button */}
      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgency} style={{ width: '100%', justifyContent: 'center' }}>
          Nova agência
        </Button>
      </div>

      {/* Agency list */}
      <div style={{ padding: '6px 8px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {filtered.map((agency) => (
          <EntityListItem
            key={agency.id}
            emoji={agency.emoji}
            fallbackEmoji="🏢"
            fallbackIcon="Agency"
            showAvatar={false}
            name={agency.name}
            active={agency.id === activeAgencyId}
            onClick={() => onSelectAgency(agency.id)}
          />
        ))}

        {isLoading && filtered.length === 0 && <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filtered.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhuma agência corresponde à busca.' : 'Use Nova agência para criar a primeira.'}
          </div>
        )}
      </div>
    </div>
  );
}
