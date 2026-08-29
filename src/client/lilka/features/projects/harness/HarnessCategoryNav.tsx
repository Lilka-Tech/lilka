import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import styles from './HarnessEditorial.module.css';
import { HARNESS_CATEGORIES, type HarnessCategory } from './harness.types';

const navStyle: CSSProperties = {
  width: 72,
  minWidth: 72,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 4,
  padding: '12px 8px',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  overflowY: 'auto',
  flexShrink: 0,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 3,
  padding: '10px 6px',
  borderRadius: 8,
  cursor: 'pointer',
  border: '1px solid transparent',
  background: 'transparent',
  width: '100%',
  textAlign: 'center',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.1s, border-color 0.1s',
};

const _itemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const itemLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.2,
  color: 'var(--lk-fg-3)',
  whiteSpace: 'nowrap',
};

const itemLabelActiveStyle: CSSProperties = {
  color: 'var(--lk-accent)',
};

const countStyle: CSSProperties = {
  fontSize: 9,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  opacity: 0.7,
};

interface HarnessCategoryNavProps {
  activeCategory: HarnessCategory;
  onCategoryChange: (category: HarnessCategory) => void;
}

export function HarnessCategoryNav({ activeCategory, onCategoryChange }: HarnessCategoryNavProps) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const { conversations } = useProjectConversations(projectId);
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });

  const counts = useMemo(() => {
    const linkedAgents = scope?.linkedAgents?.length ?? 0;
    const linkedAgencies = scope?.linkedAgencies?.length ?? 0;
    const resourcesTotal = linkedAgents + linkedAgencies + conversations.length + (commandsQuery.data?.length ?? 0);
    const workshopAgents = (agentsQuery.data ?? []).filter((a) => a.scopeProjectId === projectId).length;
    const workshopAgencies = (agenciesQuery.data ?? []).filter((a) => a.projectId === projectId).length;
    const workshopCommands = commandsQuery.data?.length ?? 0;
    const workshopTotal = workshopAgents + workshopAgencies + workshopCommands;
    return {
      overview: undefined,
      resources: resourcesTotal > 0 ? resourcesTotal : undefined,
      workshop: workshopTotal > 0 ? workshopTotal : undefined,
      settings: undefined,
    } as Record<HarnessCategory, number | undefined>;
  }, [
    scope?.linkedAgents?.length,
    scope?.linkedAgencies?.length,
    conversations.length,
    commandsQuery.data?.length,
    agentsQuery.data,
    agenciesQuery.data,
    projectId,
  ]);

  return (
    <nav style={{ ...navStyle, background: undefined }} className={styles.categoryNav} aria-label="Categorias do Harness" data-harness-category-nav>
      {HARNESS_CATEGORIES.map((category) => {
        const isActive = activeCategory === category.id;
        const count = counts[category.id];

        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onCategoryChange(category.id)}
            style={{ ...itemStyle, background: undefined, border: undefined, boxShadow: undefined }}
            className={`${styles.categoryItem} ${isActive ? styles.categoryItemActive : ''}`}
            aria-current={isActive ? 'page' : undefined}
            title={category.label}
          >
            <Icon name={category.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
            <span style={{ ...itemLabelStyle, ...(isActive ? itemLabelActiveStyle : {}) }} data-label>
              {category.label}
            </span>
            {count !== undefined && count > 0 && (
              <span style={countStyle} className={styles.categoryCount} data-count>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
