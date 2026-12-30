import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { AGENT_COPY_PREVIEW } from '@/client/lilka/utils/agentPresentation';
import type { UUID } from '@/server/shared/types/uuid';
import styles from './WorkshopImportDialog.module.css';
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

const itemStyle = (selected: boolean): CSSProperties => ({
  border: selected ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
});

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

export function isImportableProjectAgent(agent: { scopeProjectId?: string | null; type?: string | null }, targetProjectId: string): boolean {
  return agent.scopeProjectId !== targetProjectId && agent.type !== 'acp_direct' && agent.type !== 'system';
}

export function WorkshopImportDialog({ resourceType, projectId, onImported, onClose }: WorkshopImportDialogProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedProjectSkillIds, setSelectedProjectSkillIds] = useState<Set<UUID>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const utils = trpc.useUtils();

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: resourceType === 'agents', staleTime: 30_000 });
  const agenciesQuery = trpc.lineRouter.queryLines.useQuery(undefined, { enabled: resourceType === 'agencies', staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { metadataOnly: true, includeGlobal: true, includeReadOnly: true },
    { enabled: resourceType === 'agents', staleTime: 30_000 },
  );

  const copyAgentMutation = trpc.agentRouter.copyAgentToProject.useMutation();
  const copyAgencyMutation = trpc.lineRouter.copyLineToProject.useMutation();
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
        .filter((agent) => isImportableProjectAgent(agent, projectId))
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
        void utils.lineRouter.queryLines.invalidate();
        void utils.lineRouter.queryLinesByProject.invalidate({ projectId });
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
    <Dialog
      open
      onClose={onClose}
      pending={isPending}
      title={
        <span className={styles.titleRow}>
          <Icon name={resourceIcon(resourceType)} size="sm" aria-hidden="true" />
          {title}
        </span>
      }
      description={description}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" onClick={handleConfirm} disabled={!selectedId || isPending}>
            {isPending ? uiText('components.importing.f1c6a8') : uiText('workshop.import.copy.4badb8')}
          </Button>
        </>
      }
    >
      {resourceType === 'agents' && selectedId && selectedAgentProjectSkills.length > 0 ? (
        <div className={styles.skillDeps}>
          <Text as="div" size={11} weight={700} tone="secondary">
            {uiText('ui.project.skill.dependencies.60055c')}
          </Text>
          <Text as="div" tone="muted" className={styles.skillHint}>
            {uiText('ui.selected.skills.will.be.cloned.or.reused.i.6f3bc2')}
          </Text>
          {selectedAgentProjectSkills.map((skill) => (
            <Text key={skill.id} as="label" size={12} tone="default" className={styles.skillLabel}>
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
            </Text>
          ))}
        </div>
      ) : null}

      <div className={styles.searchWrap}>
        <input
          type="text"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={uiText('workshop.search.cedadf', { value0: resourceLabel(resourceType) })}
          className={styles.searchInput}
          aria-label={uiText('workshop.search.8a4181', { value0: resourceLabel(resourceType) })}
        />
      </div>

      <div className={styles.list}>
        {isLoading && (
          <div className={styles.loading}>
            <InlineStatus icon="Refresh" compact>
              {uiText('components.loading.9e0a40')}
            </InlineStatus>
          </div>
        )}
        {hasError && (
          <Text as="div" size={12} className={styles.errorText}>
            {uiText('workshop.failed.to.load.3466a2')} {resourceType === 'agents' ? uiText('workshop.agents.fa8286') : uiText('workshop.agencies.9cdebe')}.
          </Text>
        )}
        {!isLoading && !hasError && filteredItems.length === 0 && (
          <Text as="div" size={12} tone="muted" className={styles.emptyText}>
            {search.trim()
              ? uiText('workshop.no.results.for.this.search.091cae')
              : uiText('workshop.no.available.to.import.fb4f33', { value0: resourceLabel(resourceType) })}
          </Text>
        )}
        {filteredItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSelectedId(item.id)}
            className={styles.item}
            style={itemStyle(selectedId === item.id)}
            aria-pressed={selectedId === item.id}
          >
            <div className={styles.itemContent}>
              <div className={styles.itemName}>{item.name}</div>
              {item.description ? <div className={styles.itemMeta}>{item.description}</div> : null}
              <div className={styles.itemMeta}>{item.projectLabel}</div>
            </div>
          </button>
        ))}
      </div>

      {errorMessage ? (
        <div className={styles.errorWrap}>
          <InlineStatus tone="error" compact>
            {errorMessage}
          </InlineStatus>
        </div>
      ) : null}
    </Dialog>
  );
}
