import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

export interface AgentsSidebarProps {
  agents: AgentResponse[];
  activeAgentId: string | null;
  onSelectAgent: (id: string) => void | Promise<void>;
  onNewAgent: () => void;
  isLoading?: boolean;
  conversationCountByAgentId?: Record<string, number>;
}

const agentItemStyle: CSSProperties = {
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

const agentItemDefaultStyle: CSSProperties = {
  ...agentItemStyle,
  background: 'transparent',
  color: 'var(--lk-fg)',
};

const agentItemActiveStyle: CSSProperties = {
  ...agentItemStyle,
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
          const isActive = agent.id === activeAgentId;
          const conversationCount = conversationCountByAgentId?.[agent.id] ?? 0;
          return (
            <div key={agent.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => void onSelectAgent(agent.id)}
                style={{ ...(isActive ? agentItemActiveStyle : agentItemDefaultStyle), flex: 1, minWidth: 0 }}
                aria-current={isActive ? 'true' : undefined}
                title={agent.name}
              >
                <span style={emojiStyle}>{agent.emoji || '🤖'}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={nameStyle}>{agent.name}</div>
                  <div style={descriptionStyle}>
                    {conversationCount > 0 ? `${conversationCount} conversa${conversationCount === 1 ? '' : 's'}` : agent.description || 'Sem conversas ainda'}
                  </div>
                </div>
              </button>
            </div>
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
