import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { AGENT_COPY_PREVIEW } from '@/client/lilka/utils/agentPresentation';
import type { UUID } from '@/server/shared/types/uuid';
import type { WorkshopResourceType } from './workshop.types';

export interface WorkshopImportDialogProps {
  resourceType: 'agents' | 'agencies';
  projectId: string;
  onImported: (
    resourceId: string,
    copyReport?: {
      copiedPermissionCount: number;
      omittedProjectPermissionCount: number;
      resetFields: string[];
      omittedRelations: string[];
    },
  ) => void;
  onClose: () => void;
}

const OVERLAY_Z_INDEX = 70;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 'max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left))',
  overflow: 'auto',
  zIndex: OVERLAY_Z_INDEX,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalStyle: CSSProperties = {
  width: 'min(520px, 100%)',
  maxWidth: 'calc(100vw - 16px)',
  maxHeight: 'calc(100dvh - 16px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  overflow: 'hidden',
  outline: 'none',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const searchWrapStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  height: 32,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12,
  boxSizing: 'border-box',
};

const listStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  maxHeight: 360,
  overflowY: 'auto',
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const itemStyle = (selected: boolean): CSSProperties => ({
  width: '100%',
  border: selected ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
});

const itemNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemMetaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const footerStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  justifyContent: 'flex-end',
};

type ImportableItem = {
  id: string;
  name: string;
  description: string | null;
  projectLabel: string;
};

function resourceLabel(resourceType: WorkshopResourceType): string {
  return resourceType === 'agents' ? uiText('components.agent.168fed') : uiText('console.agency.bb858c');
}

function resourceIcon(resourceType: WorkshopResourceType): IconName {
  return resourceType === 'agents' ? 'Agents' : 'Agency';
}

export function WorkshopImportDialog({ resourceType, projectId, onImported, onClose }: WorkshopImportDialogProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedProjectSkillIds, setSelectedProjectSkillIds] = useState<Set<UUID>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const utils = trpc.useUtils();

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: resourceType === 'agents', staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: resourceType === 'agencies', staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { metadataOnly: true, includeGlobal: true, includeReadOnly: true },
    { enabled: resourceType === 'agents', staleTime: 30_000 },
  );

  const copyAgentMutation = trpc.agentRouter.copyAgentToProject.useMutation();
  const copyAgencyMutation = trpc.agencyRouter.copyAgencyToProject.useMutation();
  const isPending = copyAgentMutation.isPending || copyAgencyMutation.isPending;

  const projectsById = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string | null }>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, { name: project.name, emoji: project.emoji ?? null });
    }
    return map;
  }, [projectsQuery.data]);

  const importableItems = useMemo<ImportableItem[]>(() => {
    const projectLabel = (ownerProjectId: string | null | undefined): string => {
      if (!ownerProjectId) return 'Global';
      const project = projectsById.get(ownerProjectId);
      return project ? project.name : uiText('workshop.another.project.95989a');
    };
    if (resourceType === 'agents') {
      return (agentsQuery.data ?? [])
        .filter((agent) => agent.scopeProjectId !== projectId)
        .map((agent) => ({
          id: agent.id,
          name: agent.name,
          description: agent.description ?? null,
          projectLabel: projectLabel(agent.scopeProjectId),
        }));
    }

    return (agenciesQuery.data ?? [])
      .filter((agency) => agency.projectId !== projectId)
      .map((agency) => ({
        id: agency.id,
        name: agency.name,
        description: agency.description ?? null,
        projectLabel: projectLabel(typeof agency.projectId === 'string' ? agency.projectId : null),
      }));
  }, [agenciesQuery.data, agentsQuery.data, projectId, projectsById, resourceType]);

  const filteredItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return importableItems;
    return importableItems.filter(
      (item) =>
        item.name.toLowerCase().includes(term) || (item.description ?? '').toLowerCase().includes(term) || item.projectLabel.toLowerCase().includes(term),
    );
  }, [importableItems, search]);

  const selectedAgent = resourceType === 'agents' ? (agentsQuery.data ?? []).find((agent) => agent.id === selectedId) : undefined;
  const selectedAgentProjectSkills = useMemo(() => {
    if (!selectedAgent?.scopeProjectId) return [];
    const permitted = new Set((selectedAgent.toolCallPermissions ?? []).flatMap((permission) => (permission.skillId ? [permission.skillId] : [])));
    return (skillsQuery.data ?? []).filter((skill) => permitted.has(skill.id as UUID) && skill.projectId === selectedAgent.scopeProjectId);
  }, [selectedAgent, skillsQuery.data]);

  useEffect(() => {
    setSelectedProjectSkillIds(new Set(selectedAgentProjectSkills.map((skill) => skill.id as UUID)));
  }, [selectedAgentProjectSkills]);

  const isLoading = projectsQuery.isLoading || (resourceType === 'agents' ? agentsQuery.isLoading : agenciesQuery.isLoading);
  const hasError = projectsQuery.isError || (resourceType === 'agents' ? agentsQuery.isError : agenciesQuery.isError);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPending, onClose]);

  const handleConfirm = async () => {
    if (!selectedId) return;
    setErrorMessage(null);
    try {
      if (resourceType === 'agents') {
        const copied = await copyAgentMutation.mutateAsync({
          agentId: selectedId,
          targetProjectId: projectId,
          selectedProjectSkillIds: [...selectedProjectSkillIds],
        });
        void utils.agentRouter.queryAgents.invalidate();
        void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
        void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
        void utils.projectRouter.queryProjects.invalidate();
        onImported(copied.id, copied.copyReport);
      } else {
        const copied = await copyAgencyMutation.mutateAsync({ agencyId: selectedId, targetProjectId: projectId });
        void utils.agencyRouter.queryAgencies.invalidate();
        void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
        void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
        onImported(copied.id);
      }
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : uiText('workshop.could.not.import.1e7cfd', { value0: resourceLabel(resourceType) }));
    }
  };

  const title = resourceType === 'agents' ? uiText('chat.import.agent.c10db7') : uiText('workshop.import.agency.4ba8b1');
  const description = resourceType === 'agents' ? AGENT_COPY_PREVIEW : uiText('workshop.select.an.agency.from.any.project.the.agency.and.23c615');

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label={uiText('components.close.7b2006')} onClick={onClose} disabled={isPending} tabIndex={-1} style={backdropButtonStyle} />
      <div ref={dialogRef} style={modalStyle} role="dialog" aria-modal="true" aria-labelledby="workshop-import-title" tabIndex={-1}>
        <div style={headerStyle}>
          <Icon name={resourceIcon(resourceType)} size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="workshop-import-title" style={{ fontSize: 13, fontWeight: 600 }}>
              {title}
            </div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{description}</div>
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('components.close.7b2006')} onClick={onClose} disabled={isPending}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        {resourceType === 'agents' && selectedId && selectedAgentProjectSkills.length > 0 ? (
          <div style={{ padding: '0 12px 12px', display: 'grid', gap: 7 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{uiText('ui.project.skill.dependencies.60055c')}</div>
            <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{uiText('ui.selected.skills.will.be.cloned.or.reused.i.6f3bc2')}</div>
            {selectedAgentProjectSkills.map((skill) => (
              <label key={skill.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--lk-fg)' }}>
                <input
                  type="checkbox"
                  checked={selectedProjectSkillIds.has(skill.id as UUID)}
                  onChange={(event) => {
                    setSelectedProjectSkillIds((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(skill.id as UUID);
                      else next.delete(skill.id as UUID);
                      return next;
                    });
                  }}
                />
                <span>{skill.name}</span>
              </label>
            ))}
          </div>
        ) : null}

        <div style={searchWrapStyle}>
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={uiText('workshop.search.cedadf', { value0: resourceLabel(resourceType) })}
            style={searchInputStyle}
            aria-label={uiText('workshop.search.8a4181', { value0: resourceLabel(resourceType) })}
          />
        </div>

        <div style={listStyle}>
          {isLoading && (
            <div style={{ padding: 16, textAlign: 'center' }}>
              <InlineStatus icon="Refresh" compact>
                {uiText('components.loading.9e0a40')}
              </InlineStatus>
            </div>
          )}
          {hasError && (
            <div style={{ padding: 16, color: 'var(--lk-error)', fontSize: 12, textAlign: 'center' }}>
              {uiText('workshop.failed.to.load.3466a2')} {resourceType === 'agents' ? uiText('workshop.agents.fa8286') : uiText('workshop.agencies.9cdebe')}.
            </div>
          )}
          {!isLoading && !hasError && filteredItems.length === 0 && (
            <div style={{ padding: 16, color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center' }}>
              {search.trim()
                ? uiText('workshop.no.results.for.this.search.091cae')
                : uiText('workshop.no.available.to.import.fb4f33', { value0: resourceLabel(resourceType) })}
            </div>
          )}
          {filteredItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              style={itemStyle(selectedId === item.id)}
              aria-pressed={selectedId === item.id}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={itemNameStyle}>{item.name}</div>
                {item.description ? <div style={itemMetaStyle}>{item.description}</div> : null}
                <div style={itemMetaStyle}>{item.projectLabel}</div>
              </div>
            </button>
          ))}
        </div>

        {errorMessage ? (
          <div style={{ padding: '0 12px 8px' }}>
            <InlineStatus tone="error" compact>
              {errorMessage}
            </InlineStatus>
          </div>
        ) : null}

        <div style={footerStyle}>
          <Button size="sm" onClick={onClose} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" onClick={handleConfirm} disabled={!selectedId || isPending}>
            {isPending ? uiText('components.importing.f1c6a8') : uiText('workshop.import.copy.4badb8')}
          </Button>
        </div>
      </div>
    </div>
  );
}
