import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import {
  type AgentSidebarGroupId,
  type AgentSidebarItem,
  classifyAgentGroup,
  findDuplicateAgentNames,
  getAgentListLabel,
  getAgentSidebarMeta,
  getAgentSidebarTypeLabel,
} from '@/client/lilka/features/agents/agentPresentation';

export interface AgentsSidebarProps {
  agents: AgentSidebarItem[];
  activeAgentId: string | null;
  onSelectAgent: (id: string) => void | Promise<void>;
  onNewAgent: () => void;
  isLoading?: boolean;
}

const groupMeta: Record<AgentSidebarGroupId, { label: string }> = {
  lilka: { label: 'Assistentes Lilka' },
  user: { label: 'Agentes LLM' },
  acp: { label: 'ACP externo' },
  system: { label: 'Sistema' },
};

const groupOrder: AgentSidebarGroupId[] = ['lilka', 'user', 'acp', 'system'];

export function AgentsSidebar({ agents, activeAgentId, onSelectAgent, isLoading }: AgentsSidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<AgentSidebarGroupId>>(new Set());

  const toggleGroup = (id: AgentSidebarGroupId) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = agents.filter((a) => {
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q);
    });
    const duplicateNames = findDuplicateAgentNames(filtered);
    const sorted = [...filtered].sort((a, b) => {
      const groupA = groupOrder.indexOf(classifyAgentGroup(a));
      const groupB = groupOrder.indexOf(classifyAgentGroup(b));
      if (groupA !== groupB) return groupA - groupB;
      return a.name.localeCompare(b.name);
    });
    return groupOrder
      .map((id) => ({
        id,
        agents: sorted.filter((agent) => classifyAgentGroup(agent) === id),
        duplicateNames,
      }))
      .filter((group) => group.agents.length > 0);
  }, [agents, query]);

  const filteredCount = grouped.reduce((count, group) => count + group.agents.length, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ padding: '8px 8px 4px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar agentes…"
            style={{ ...inputStyle, paddingLeft: 26, minHeight: 32, fontSize: 12 }}
            aria-label="Buscar agentes"
          />
        </div>
      </div>

      <div style={{ padding: '4px 6px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 0 }}>
        {grouped.map((group) => {
          const isCollapsed = !query && collapsedGroups.has(group.id);
          return (
            <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 0, marginBottom: 4 }}>
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '5px 8px',
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  color: 'var(--lk-fg-3)',
                  fontSize: 10,
                  fontWeight: 650,
                  letterSpacing: 0.2,
                  borderRadius: 4,
                  transition: 'background 100ms',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--lk-accent-soft)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
              >
                <Icon
                  name="Chev"
                  size="sm"
                  style={{
                    color: 'var(--lk-fg-4)',
                    transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                    transition: 'transform 120ms',
                  }}
                />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
                  {groupMeta[group.id].label}
                </span>
                <Chip style={{ height: 16, fontSize: 9.5, padding: '0 5px' }}>{group.agents.length}</Chip>
              </button>
              {!isCollapsed &&
                group.agents.map((agent) => (
                  <EntityListItem
                    key={agent.id}
                    emoji={agent.emoji}
                    fallbackEmoji="🤖"
                    fallbackIcon={group.id === 'acp' ? 'Terminal' : group.id === 'system' ? 'Settings' : 'Agents'}
                    showAvatar={false}
                    name={getAgentListLabel(agent)}
                    typeLabel={getAgentSidebarTypeLabel(agent)}
                    meta={getAgentSidebarMeta(agent, group.duplicateNames)}
                    active={agent.id === activeAgentId}
                    onClick={() => onSelectAgent(agent.id)}
                  />
                ))}
            </div>
          );
        })}

        {isLoading && filteredCount === 0 && <div style={{ padding: 14, fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>Carregando…</div>}

        {!isLoading && filteredCount === 0 && (
          <div style={{ padding: 14, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhum agente encontrado.' : 'Nenhum agente ainda. Crie um agente LLM ou ACP externo.'}
          </div>
        )}
      </div>
    </div>
  );
}
