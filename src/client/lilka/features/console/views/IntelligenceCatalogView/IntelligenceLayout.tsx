import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { trpc } from '@/client/lilka/service';
import { type CatalogItem, IntelligenceDetailPanel } from './IntelligenceDetailPanel';
import { SystemBehaviorDetailPanel } from './SystemBehaviorDetailPanel';

type CatalogEntityType = 'agent' | 'agency' | 'command' | 'system-behavior';
type IntelligenceCategory = 'by-project' | 'system-behaviors' | 'agents' | 'agencies' | 'commands';

const INTELLIGENCE_CATEGORIES: ContextNavItem[] = [
  { id: 'by-project', label: 'Por projeto', icon: 'FolderOpen' },
  { id: 'system-behaviors', label: 'Comportamentos do sistema', icon: 'Bolt' },
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
  { id: 'commands', label: 'Comandos', icon: 'Terminal' },
];

function typeLabel(type: CatalogEntityType): string {
  switch (type) {
    case 'agent':
      return 'Agente';
    case 'agency':
      return 'Agência';
    case 'command':
      return 'Comando';
    case 'system-behavior':
      return 'Comportamento do sistema';
  }
}

function typeIcon(type: CatalogEntityType): ConsoleCatalogGridItem['icon'] {
  switch (type) {
    case 'agent':
      return 'Agents';
    case 'agency':
      return 'Agency';
    case 'command':
      return 'Terminal';
    case 'system-behavior':
      return 'Bolt';
  }
}

function categoryTitle(category: IntelligenceCategory): string {
  switch (category) {
    case 'agents':
      return 'Agentes';
    case 'agencies':
      return 'Agências';
    case 'commands':
      return 'Comandos';
    case 'by-project':
      return 'Por projeto';
    case 'system-behaviors':
      return 'Comportamentos do sistema';
  }
}

function toGridItem(item: CatalogItem): ConsoleCatalogGridItem {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    meta: item.projectName ? `${item.projectEmoji || '📁'} ${item.projectName}` : 'Sem projeto',
    icon: typeIcon(item.type),
    searchableText: `${item.type} ${item.projectName ?? ''}`,
    badges: <Chip>{typeLabel(item.type)}</Chip>,
  };
}

export function IntelligenceLayout({ readOnly = false }: { readOnly?: boolean } = {}) {
  const navigate = useNavigate();
  const [category, setCategory] = useState<IntelligenceCategory>('by-project');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const behaviorsQuery = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(undefined, { staleTime: 30_000 });

  const projectsById = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string | null }>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, { name: project.name, emoji: project.emoji ?? null });
    }
    return map;
  }, [projectsQuery.data]);

  const entityToProject = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      for (const agentId of project.linkedAgentIds ?? []) {
        map.set(agentId, project.id);
      }
      for (const agencyId of project.linkedAgencyIds ?? []) {
        map.set(agencyId, project.id);
      }
    }
    return map;
  }, [projectsQuery.data]);

  const projectIds = useMemo(() => (projectsQuery.data ?? []).map((p) => p.id), [projectsQuery.data]);
  const commandQueries = trpc.useQueries((t) => projectIds.map((pid) => t.commandRouter.queryCommands({ projectId: pid }, { staleTime: 30_000 })));

  const commandsByProject = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string; description: string | null }>>();
    for (let i = 0; i < projectIds.length; i++) {
      const data = commandQueries[i]?.data as Array<{ id: string; name: string; description?: string | null }> | undefined;
      if (data) {
        map.set(
          projectIds[i],
          data.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description ?? null,
          })),
        );
      }
    }
    return map;
  }, [projectIds, commandQueries]);

  const catalogItems: CatalogItem[] = useMemo(() => {
    const items: CatalogItem[] = [];

    for (const behavior of behaviorsQuery.data ?? []) {
      items.push({
        id: behavior.key,
        name: behavior.name,
        description: behavior.description,
        type: 'system-behavior',
        projectId: null,
        projectName: null,
        projectEmoji: null,
      });
    }

    for (const agent of agentsQuery.data ?? []) {
      const projectId = entityToProject.get(agent.id) ?? null;
      const project = projectId ? projectsById.get(projectId) : null;
      items.push({
        id: agent.id,
        name: agent.name,
        description: agent.description ?? null,
        type: 'agent',
        projectId,
        projectName: project?.name ?? null,
        projectEmoji: project?.emoji ?? null,
      });
    }

    for (const agency of agenciesQuery.data ?? []) {
      const projectId = entityToProject.get(agency.id) ?? null;
      const project = projectId ? projectsById.get(projectId) : null;
      items.push({
        id: agency.id,
        name: agency.name,
        description: agency.description ?? null,
        type: 'agency',
        projectId,
        projectName: project?.name ?? null,
        projectEmoji: project?.emoji ?? null,
      });
    }

    for (const project of projectsQuery.data ?? []) {
      const projectInfo = projectsById.get(project.id);
      for (const command of commandsByProject.get(project.id) ?? []) {
        items.push({
          id: command.id,
          name: command.name,
          description: command.description ?? null,
          type: 'command',
          projectId: project.id,
          projectName: projectInfo?.name ?? null,
          projectEmoji: projectInfo?.emoji ?? null,
        });
      }
    }

    return items;
  }, [agentsQuery.data, agenciesQuery.data, behaviorsQuery.data, entityToProject, projectsById, projectsQuery.data, commandsByProject]);

  const categoryFilteredItems = useMemo(() => {
    switch (category) {
      case 'agents':
        return catalogItems.filter((i) => i.type === 'agent');
      case 'agencies':
        return catalogItems.filter((i) => i.type === 'agency');
      case 'commands':
        return catalogItems.filter((i) => i.type === 'command');
      case 'by-project':
        return catalogItems.filter((i) => i.type !== 'system-behavior');
      case 'system-behaviors':
        return catalogItems.filter((i) => i.type === 'system-behavior');
    }
  }, [catalogItems, category]);

  const projectSections = useMemo<ConsoleCatalogGridSection[]>(() => {
    if (category !== 'by-project') return [];

    const sections = (projectsQuery.data ?? [])
      .map((project) => {
        const items = catalogItems.filter((item) => item.projectId === project.id).map(toGridItem);
        return {
          title: `${project.emoji || '📁'} ${project.name}`,
          items,
        };
      })
      .filter((section) => section.items.length > 0)
      .sort((a, b) => a.title.localeCompare(b.title));

    const unassignedItems = catalogItems.filter((item) => !item.projectId).map(toGridItem);
    if (unassignedItems.length > 0) {
      sections.push({ title: 'Sem projeto', items: unassignedItems });
    }

    return sections;
  }, [catalogItems, category, projectsQuery.data]);

  const categoryCounts = useMemo(
    () =>
      ({
        'by-project': catalogItems.length,
        'system-behaviors': catalogItems.filter((i) => i.type === 'system-behavior').length,
        agents: catalogItems.filter((i) => i.type === 'agent').length,
        agencies: catalogItems.filter((i) => i.type === 'agency').length,
        commands: catalogItems.filter((i) => i.type === 'command').length,
      }) as Record<IntelligenceCategory, number>,
    [catalogItems],
  );

  const categoriesWithCounts = useMemo(
    () =>
      INTELLIGENCE_CATEGORIES.filter((category) => !readOnly || category.id !== 'system-behaviors').map((c) => ({
        ...c,
        count: categoryCounts[c.id as IntelligenceCategory],
      })),
    [categoryCounts, readOnly],
  );

  const isLoading =
    agentsQuery.isLoading || agenciesQuery.isLoading || behaviorsQuery.isLoading || projectsQuery.isLoading || commandQueries.some((q) => q?.isLoading);
  const hasError =
    agentsQuery.isError || agenciesQuery.isError || behaviorsQuery.isError || projectsQuery.isError || commandQueries.some((query) => query?.isError);

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    return catalogItems.find((i) => i.id === selectedId) ?? null;
  }, [catalogItems, selectedId]);

  const gridItems = useMemo(() => categoryFilteredItems.map(toGridItem), [categoryFilteredItems]);
  const title = categoryTitle(category);

  if (selectedItem) {
    if (readOnly) {
      const resourceType = selectedItem.type === 'agent' ? 'agents' : selectedItem.type === 'agency' ? 'agencies' : 'commands';
      return (
        <ContentShell
          breadcrumbs={['Console', 'Intelligence', selectedItem.name]}
          title={selectedItem.name}
          description="Catálogo somente leitura. A configuração pertence ao projeto."
          icon={typeIcon(selectedItem.type)}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{selectedItem.projectName ?? 'Recurso sem projeto vinculado'}</div>
            {selectedItem.projectId ? (
              <div>
                <Button variant="primary" onClick={() => navigate(`/projects/${selectedItem.projectId}/harness/workshop/${resourceType}/${selectedItem.id}`)}>
                  Abrir no projeto
                </Button>
              </div>
            ) : null}
          </div>
        </ContentShell>
      );
    }
    return (
      <WorkspaceShell>
        <ContextNav
          items={categoriesWithCounts}
          activeId={category}
          onSelect={(id) => {
            setCategory(id as IntelligenceCategory);
            setSelectedId(null);
          }}
          ariaLabel="Categorias de inteligência"
        />
        <ContentShell
          breadcrumbs={['Console', 'Intelligence', selectedItem.name]}
          title={selectedItem.name}
          description={`${typeLabel(selectedItem.type)} · ${selectedItem.projectName ?? 'Sem projeto'}`}
          icon={typeIcon(selectedItem.type)}
          headerActions={<ConsoleBackButton onClick={() => setSelectedId(null)} />}
        >
          {selectedItem.type === 'system-behavior' ? (
            <SystemBehaviorDetailPanel behaviorKey={selectedItem.id as never} />
          ) : (
            <IntelligenceDetailPanel item={selectedItem} />
          )}
        </ContentShell>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <ContextNav
        items={categoriesWithCounts}
        activeId={category}
        onSelect={(id) => {
          setCategory(id as IntelligenceCategory);
          setSelectedId(null);
        }}
        ariaLabel="Categorias de inteligência"
      />
      <ContentShell
        breadcrumbs={['Console', 'Intelligence', title]}
        title={title}
        description="Catálogo global de agentes, agências e comandos de todos os projetos."
        icon="Agents"
      >
        <ConsoleCatalogGrid
          items={category === 'by-project' ? undefined : gridItems}
          sections={category === 'by-project' ? projectSections : undefined}
          isLoading={isLoading}
          errorMessage={hasError ? 'Falha ao carregar o catálogo de inteligência.' : null}
          emptyTitle="Nenhum item encontrado"
          emptyDescription="Crie agentes, agências ou comandos em um projeto para visualizá-los aqui."
          searchPlaceholder="Buscar agente, agência ou comando..."
          onItemClick={setSelectedId}
          ariaLabel="Catálogo de inteligência"
        />
      </ContentShell>
    </WorkspaceShell>
  );
}
