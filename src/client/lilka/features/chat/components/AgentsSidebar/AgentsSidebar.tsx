import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';

type AgentSidebarItem = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
};

export interface AgentsSidebarProps {
  agents: AgentSidebarItem[];
  activeAgentId: string | null;
  onSelectAgent: (id: string) => void | Promise<void>;
  onNewAgent: () => void;
  isLoading?: boolean;
  conversationCountByAgentId?: Record<string, number>;
}

export function AgentsSidebar({ agents, activeAgentId, onSelectAgent, onNewAgent, isLoading, conversationCountByAgentId }: AgentsSidebarProps) {
  const [query, setQuery] = useState('');

  const sorted = useMemo(() => [...agents].sort((a, b) => a.name.localeCompare(b.name)), [agents]);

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
            placeholder="Buscar agentes…"
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label="Buscar agentes"
          />
        </div>
      </div>

      {/* New agent button */}
      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgent} style={{ width: '100%', justifyContent: 'center' }}>
          Novo agente
        </Button>
      </div>

      {/* Agent list */}
      <div style={{ padding: '6px 8px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {filtered.map((agent) => {
          const conversationCount = conversationCountByAgentId?.[agent.id] ?? 0;
          const meta =
            conversationCount > 0 ? `${conversationCount} conversa${conversationCount === 1 ? '' : 's'}` : agent.description || 'Sem conversas ainda';
          return (
            <EntityListItem
              key={agent.id}
              emoji={agent.emoji}
              fallbackEmoji="🤖"
              name={agent.name}
              typeLabel="Agente"
              meta={meta}
              active={agent.id === activeAgentId}
              onClick={() => onSelectAgent(agent.id)}
            />
          );
        })}

        {isLoading && filtered.length === 0 && <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filtered.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhum agente encontrado.' : 'Nenhum agente ainda.'}
          </div>
        )}
      </div>
    </div>
  );
}
