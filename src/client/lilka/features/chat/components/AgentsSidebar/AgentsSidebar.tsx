import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Stagger } from '@/client/lilka/components/motion';
import { t as uiText } from '@/client/lilka/i18n';
import {
  type AgentSidebarGroupId,
  type AgentSidebarItem,
  classifyAgentGroup,
  findDuplicateAgentNames,
  getAgentListLabel,
  getAgentSidebarMeta,
  getAgentSidebarTypeLabel,
} from '@/client/lilka/utils/agentPresentation';

export interface AgentsSidebarProps {
  agents: AgentSidebarItem[];
  activeAgentId: string | null;
  onSelectAgent: (id: string) => void | Promise<void>;
  onNewAgent: () => void;
  isLoading?: boolean;
}

type AgentFilter = 'all' | AgentSidebarGroupId;

const groupMeta: Record<AgentSidebarGroupId, { label: string }> = {
  system: { label: uiText('components.system.c00416') },
  user: { label: uiText('chat.my.agents.da37ad') },
  acp: { label: uiText('components.external.acp.e4f0d1') },
};

const groupOrder: AgentSidebarGroupId[] = ['system', 'user', 'acp'];

const FILTER_OPTIONS: Array<{ id: AgentFilter; label: string }> = [
  { id: 'all', label: uiText('chat.all.a4114a') },
  { id: 'user', label: uiText('components.mine.c8ed7f') },
  { id: 'system', label: uiText('components.system.c00416') },
  { id: 'acp', label: 'ACP' },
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

export function AgentsSidebar({ agents, activeAgentId, onSelectAgent, isLoading }: AgentsSidebarProps) {
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<AgentFilter>('all');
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
      if (groupFilter !== 'all' && classifyAgentGroup(a) !== groupFilter) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || (a.displayName ?? '').toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q);
    });
    const duplicateNames = findDuplicateAgentNames(filtered);
    const sorted = [...filtered].sort((a, b) => {
      const groupA = groupOrder.indexOf(classifyAgentGroup(a));
      const groupB = groupOrder.indexOf(classifyAgentGroup(b));
      if (groupA !== groupB) return groupA - groupB;
      return getAgentListLabel(a).localeCompare(getAgentListLabel(b));
    });

    if (groupFilter !== 'all') {
      return [{ id: groupFilter, agents: sorted, duplicateNames }];
    }

    return groupOrder
      .map((id) => ({
        id,
        agents: sorted.filter((agent) => classifyAgentGroup(agent) === id),
        duplicateNames,
      }))
      .filter((group) => group.agents.length > 0);
  }, [agents, groupFilter, query]);

  const filteredCount = grouped.reduce((count, group) => count + group.agents.length, 0);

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
            aria-label={uiText('chat.search.agents.0f7a02')}
          />
        </div>
      </div>

      <fieldset style={{ ...filterRowStyle, border: 'none', margin: 0, padding: '0 8px 6px' }} aria-label={uiText('chat.filter.agents.e398a9')}>
        {FILTER_OPTIONS.map((option) => {
          const active = groupFilter === option.id;
          return (
            <button key={option.id} type="button" aria-pressed={active} onClick={() => setGroupFilter(option.id)} style={filterChipStyle(active)}>
              {option.label}
            </button>
          );
        })}
      </fieldset>

      <div style={{ padding: '0 6px 6px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 0 }}>
        {grouped.map((group) => {
          const isCollapsed = groupFilter === 'all' && !query && collapsedGroups.has(group.id);
          const showGroupHeader = groupFilter === 'all';
          return (
            <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 0, marginBottom: 4 }}>
              {showGroupHeader ? (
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
              ) : null}
              {!isCollapsed && (
                <Stagger>
                  {group.agents.map((agent) => (
                    <EntityListItem
                      key={agent.id}
                      fallbackIcon={group.id === 'acp' ? 'Terminal' : group.id === 'system' ? 'Settings' : 'Agents'}
                      showAvatar
                      name={getAgentListLabel(agent)}
                      typeLabel={getAgentSidebarTypeLabel(agent)}
                      meta={getAgentSidebarMeta(agent, group.duplicateNames)}
                      active={agent.id === activeAgentId}
                      onClick={() => onSelectAgent(agent.id)}
                    />
                  ))}
                </Stagger>
              )}
            </div>
          );
        })}

        {isLoading && filteredCount === 0 && (
          <div style={{ padding: 14, fontSize: 11, color: 'var(--lk-fg-3)', textAlign: 'center' }}>{uiText('components.loading.bca482')}</div>
        )}

        {!isLoading && filteredCount === 0 && (
          <div style={{ padding: 14, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query || groupFilter !== 'all'
              ? uiText('chat.no.agents.match.the.filters.415122')
              : uiText('chat.no.agents.yet.create.an.llm.or.external.acp.4d7774')}
          </div>
        )}
      </div>
    </div>
  );
}
