import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ToggleFilterChip } from '@/client/lilka/components/molecules/ToggleFilterChip';
import { Stagger } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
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
import styles from './AgentsSidebar.module.css';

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
    <Stack className={styles.root}>
      <div className={styles.searchSection}>
        <div className={styles.searchWrap}>
          <Icon name="Search" size="sm" className={styles.searchIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={uiText('chat.search.by.name.or.description.e28084')}
            style={{ ...inputStyle, paddingLeft: 26, minHeight: 32, fontSize: 12 }}
            aria-label={uiText('chat.search.agents.0f7a02')}
          />
        </div>
      </div>

      <fieldset className={styles.filterRow} aria-label={uiText('chat.filter.agents.e398a9')}>
        {FILTER_OPTIONS.map((option) => {
          const active = groupFilter === option.id;
          return (
            <ToggleFilterChip key={option.id} active={active} onClick={() => setGroupFilter(option.id)}>
              {option.label}
            </ToggleFilterChip>
          );
        })}
      </fieldset>

      <div className={styles.list}>
        {grouped.map((group) => {
          const isCollapsed = groupFilter === 'all' && !query && collapsedGroups.has(group.id);
          const showGroupHeader = groupFilter === 'all';
          return (
            <Stack key={group.id} gap={0} className={styles.group}>
              {showGroupHeader ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className={styles.groupHeader}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--lk-accent-soft)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                >
                  <Icon
                    name="Chev"
                    size="sm"
                    className={styles.groupChevron}
                    style={{
                      transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                    }}
                  />
                  <span className={styles.groupLabel}>
                    {groupMeta[group.id].label}
                  </span>
                  <Chip className={styles.groupCount}>{group.agents.length}</Chip>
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
            </Stack>
          );
        })}

        {isLoading && filteredCount === 0 && (
          <Text as="div" size={11} tone="muted" className={styles.loadingText}>{uiText('components.loading.bca482')}</Text>
        )}

        {!isLoading && filteredCount === 0 && (
          <EmptyState
            icon="Agents"
            density="inline"
            title={
              query || groupFilter !== 'all'
                ? uiText('chat.no.agents.match.the.filters.415122')
                : uiText('chat.no.agents.yet.create.an.llm.or.external.acp.4d7774')
            }
            role="status"
          />
        )}
      </div>
    </Stack>
  );
}
