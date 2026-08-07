import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { trpc } from '@/client/lilka/service';
import { WORKSHOP_RESOURCE_TYPES, type WorkshopResourceType } from './workshop.types';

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

const itemActiveStyle: CSSProperties = {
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

interface WorkshopResourceTypeNavProps {
  activeType: WorkshopResourceType;
  onTypeChange: (type: WorkshopResourceType) => void;
  projectId: string;
}

export function WorkshopResourceTypeNav({ activeType, onTypeChange, projectId }: WorkshopResourceTypeNavProps) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { staleTime: 10_000 });

  const counts = useMemo(() => {
    const agents = (agentsQuery.data ?? []).filter((a) => a.scopeProjectId === projectId).length;
    const agencies = (agenciesQuery.data ?? []).filter((a) => a.projectId === projectId).length;
    const commands = (commandsQuery.data ?? []).length;
    return { agents, agencies, commands };
  }, [agentsQuery.data, agenciesQuery.data, commandsQuery.data, projectId]);

  return (
    <nav style={navStyle} aria-label="Tipos de recurso" data-workshop-type-nav>
      {WORKSHOP_RESOURCE_TYPES.map((type) => {
        const isActive = activeType === type.id;
        const count = counts[type.id];

        return (
          <button
            key={type.id}
            type="button"
            onClick={() => onTypeChange(type.id)}
            style={{ ...itemStyle, ...(isActive ? itemActiveStyle : {}) }}
            aria-current={isActive ? 'page' : undefined}
            title={type.label}
          >
            <Icon name={type.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
            <span style={{ ...itemLabelStyle, ...(isActive ? itemLabelActiveStyle : {}) }} data-label>
              {type.label}
            </span>
            {count > 0 && (
              <span style={countStyle} data-count>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
