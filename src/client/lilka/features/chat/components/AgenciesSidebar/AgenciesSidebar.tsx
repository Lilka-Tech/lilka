import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';

export interface AgenciesSidebarProps {
  agencies: AgencyResponse[];
  activeAgencyId: string | null;
  onSelectAgency: (id: string) => void;
  onNewAgency: () => void;
  isLoading?: boolean;
}

const agencyItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 8px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
  border: 'none',
  width: '100%',
  textAlign: 'left',
  transition: 'background 0.12s, color 0.12s',
};

const agencyItemDefaultStyle: CSSProperties = {
  ...agencyItemStyle,
  background: 'transparent',
  color: 'var(--lk-fg)',
};

const agencyItemActiveStyle: CSSProperties = {
  ...agencyItemStyle,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const emojiStyle: CSSProperties = {
  fontSize: 14,
  lineHeight: 1,
  flexShrink: 0,
  width: 20,
  textAlign: 'center',
};

const nameStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const descriptionStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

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
        {filtered.map((agency) => {
          const isActive = agency.id === activeAgencyId;
          return (
            <button
              key={agency.id}
              type="button"
              onClick={() => onSelectAgency(agency.id)}
              style={isActive ? agencyItemActiveStyle : agencyItemDefaultStyle}
              aria-current={isActive ? 'true' : undefined}
              title={agency.name}
            >
              <span style={emojiStyle}>{agency.emoji || '🤖'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={nameStyle}>{agency.name}</div>
                <div style={descriptionStyle}>{agency.description || 'Selecione para gerenciar tasks'}</div>
              </div>
            </button>
          );
        })}

        {isLoading && filtered.length === 0 && <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filtered.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhuma agência encontrada.' : 'Nenhuma agência ainda.'}
          </div>
        )}
      </div>
    </div>
  );
}
