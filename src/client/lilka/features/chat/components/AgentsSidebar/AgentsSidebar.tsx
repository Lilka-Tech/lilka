import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';

type AgentSidebarItem = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  type?: string;
};

export interface AgentsSidebarProps {
  agents: AgentSidebarItem[];
  activeAgentId: string | null;
  onSelectAgent: (id: string) => void | Promise<void>;
  onNewAgent: () => void;
  isLoading?: boolean;
}

const LILKA_ASSISTANT_NAMES = new Set(['Assistente Geral', 'Orch']);
const SYSTEM_AGENT_NAMES = new Set(['Memory Manager', 'Improvement Manager', 'Self-Improvement']);

const groupMeta = {
  lilka: { label: 'Assistentes do Lilka' },
  user: { label: 'Agentes do usuário' },
  acp: { label: 'ACPs' },
  system: { label: 'Sistema' },
} as const;

type AgentGroupId = keyof typeof groupMeta;

function classifyAgent(agent: AgentSidebarItem): AgentGroupId {
  if (agent.type === 'system' || SYSTEM_AGENT_NAMES.has(agent.name)) return 'system';
  if (agent.type === 'acp') return 'acp';
  if (LILKA_ASSISTANT_NAMES.has(agent.name)) return 'lilka';
  return 'user';
}

export function AgentsSidebar({ agents, activeAgentId, onSelectAgent, onNewAgent, isLoading }: AgentsSidebarProps) {
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const groupOrder: AgentGroupId[] = ['lilka', 'user', 'acp', 'system'];
    const typeOrder = { internal: 0, acp: 1, system: 2 };
    const filtered = agents.filter((a) => {
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q);
    });
    const sorted = [...filtered].sort((a, b) => {
      const groupA = groupOrder.indexOf(classifyAgent(a));
      const groupB = groupOrder.indexOf(classifyAgent(b));
      if (groupA !== groupB) return groupA - groupB;
      const orderA = typeOrder[a.type as keyof typeof typeOrder] ?? 0;
      const orderB = typeOrder[b.type as keyof typeof typeOrder] ?? 0;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name);
    });
    return groupOrder.map((id) => ({ id, agents: sorted.filter((agent) => classifyAgent(agent) === id) })).filter((group) => group.agents.length > 0);
  }, [agents, query]);

  const filteredCount = grouped.reduce((count, group) => count + group.agents.length, 0);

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
        {grouped.map((group) => (
          <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 1, marginBottom: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 8px 4px',
                color: 'var(--lk-fg-3)',
                fontSize: 10.5,
                fontWeight: 650,
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{groupMeta[group.id].label}</span>
              <Chip style={{ height: 18, fontSize: 10 }}>{group.agents.length}</Chip>
            </div>
            {group.agents.map((agent) => (
              <EntityListItem
                key={agent.id}
                emoji={agent.emoji}
                fallbackEmoji="🤖"
                fallbackIcon={group.id === 'acp' ? 'Terminal' : group.id === 'system' ? 'Settings' : 'Agents'}
                showAvatar={false}
                name={agent.name}
                active={agent.id === activeAgentId}
                onClick={() => onSelectAgent(agent.id)}
              />
            ))}
          </div>
        ))}

        {isLoading && filteredCount === 0 && <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filteredCount === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhum agente encontrado.' : 'Nenhum agente ainda. Crie um agente para definir modelo, instruções, skills e permissões.'}
          </div>
        )}
      </div>
    </div>
  );
}
