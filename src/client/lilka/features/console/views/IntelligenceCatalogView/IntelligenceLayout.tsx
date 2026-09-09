import { useMemo, useState } from 'react';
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
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type CatalogItem, IntelligenceDetailPanel } from './IntelligenceDetailPanel';

type CatalogEntityType = 'agent' | 'agency' | 'command' | 'custom-tool';
type IntelligenceCategory = 'by-project' | 'tools' | 'agents' | 'agencies' | 'commands';

const INTELLIGENCE_CATEGORIES: ContextNavItem[] = [
  { id: 'by-project', label: uiText('console.by.project.0cea9b'), icon: 'FolderOpen' },
  { id: 'tools', label: uiText('components.custom.tools.aa3cec'), icon: 'Bolt' },
  { id: 'agents', label: uiText('components.agents.9930c6'), icon: 'Agents' },
  { id: 'agencies', label: uiText('components.agencies.24a882'), icon: 'Agency' },
  { id: 'commands', label: uiText('components.commands.0c3e00'), icon: 'Terminal' },
];

function typeLabel(type: CatalogEntityType): string {
  switch (type) {
    case 'agent':
      return uiText('components.agent.354b2d');
    case 'agency':
      return uiText('components.agency.0a20ba');
    case 'command':
      return uiText('components.command.b03980');
    case 'custom-tool':
      return uiText('components.custom.tool.5f4a1e');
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
    case 'custom-tool':
      return 'Bolt';
  }
}

function categoryTitle(category: IntelligenceCategory): string {
  switch (category) {
    case 'agents':
      return uiText('components.agents.9930c6');
    case 'agencies':
      return uiText('components.agencies.24a882');
    case 'commands':
      return uiText('components.commands.0c3e00');
    case 'by-project':
      return uiText('console.by.project.0cea9b');
    case 'tools':
      return uiText('components.custom.tools.aa3cec');
  }
}

export function catalogItemKey(item: Pick<CatalogItem, 'id' | 'type' | 'projectId'>): string {
  return JSON.stringify([item.type, item.projectId, item.id]);
}

function toGridItem(item: CatalogItem): ConsoleCatalogGridItem {
  return {
    id: catalogItemKey(item),
    name: item.name,
    description: item.description,
    meta: item.projectName ? item.projectName : uiText('console.global.no.project.dad8bf'),
    icon: typeIcon(item.type),
    searchableText: `${item.type} ${item.projectName ?? ''}`,
    badges: <Chip>{typeLabel(item.type)}</Chip>,
  };
}

export function IntelligenceLayout({ readOnly = false }: { readOnly?: boolean } = {}) {
  const [category, setCategory] = useState<IntelligenceCategory>('by-project');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });

  const projectsById = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string | null }>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, { name: project.name, emoji: project.emoji ?? null });
    }
    return map;
  }, [projectsQuery.data]);

  const projectIds = useMemo(() => (projectsQuery.data ?? []).map((p) => p.id), [projectsQuery.data]);
  const commandQueries = trpc.useQueries((t) => projectIds.map((pid) => t.commandRouter.queryCommands({ projectId: pid }, { staleTime: 30_000 })));

  const toolQueries = trpc.useQueries((t) => projectIds.map((projectId) => t.customToolRouter.list({ projectId }, { staleTime: 30_000 })));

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

    for (const agent of agentsQuery.data ?? []) {
      const projectId = agent.scopeType === 'project' ? (agent.scopeProjectId ?? null) : null;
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
      const projectId = typeof agency.projectId === 'string' ? agency.projectId : null;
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

    for (let index = 0; index < projectIds.length; index++) {
      const projectId = projectIds[index];
      const project = projectsById.get(projectId);
      for (const tool of toolQueries[index]?.data?.tools ?? []) {
        items.push({
          id: tool.ref,
          name: tool.name,
          description: tool.description ?? null,
          type: 'custom-tool',
          projectId,
          projectName: project?.name ?? null,
          projectEmoji: project?.emoji ?? null,
        });
      }
    }

    return items;
  }, [agentsQuery.data, agenciesQuery.data, projectsById, projectsQuery.data, commandsByProject, toolQueries, projectIds]);

  const categoryFilteredItems = useMemo(() => {
    switch (category) {
      case 'agents':
        return catalogItems.filter((i) => i.type === 'agent');
      case 'agencies':
        return catalogItems.filter((i) => i.type === 'agency');
      case 'commands':
        return catalogItems.filter((i) => i.type === 'command');
      case 'by-project':
        return catalogItems;
      case 'tools':
        return catalogItems.filter((i) => i.type === 'custom-tool');
    }
  }, [catalogItems, category]);

  const projectSections = useMemo<ConsoleCatalogGridSection[]>(() => {
    if (category !== 'by-project') return [];

    const sections = (projectsQuery.data ?? [])
      .map((project) => {
        const items = catalogItems.filter((item) => item.projectId === project.id).map(toGridItem);
        return {
          title: project.name,
          items,
        };
      })
      .filter((section) => section.items.length > 0)
      .sort((a, b) => a.title.localeCompare(b.title));

    const unassignedItems = catalogItems.filter((item) => !item.projectId).map(toGridItem);
    if (unassignedItems.length > 0) {
      sections.push({ title: uiText('console.no.project.ef1fd8'), items: unassignedItems });
    }

    return sections;
  }, [catalogItems, category, projectsQuery.data]);

  const categoryCounts = useMemo(
    () =>
      ({
        'by-project': catalogItems.length,
        tools: catalogItems.filter((i) => i.type === 'custom-tool').length,
        agents: catalogItems.filter((i) => i.type === 'agent').length,
        agencies: catalogItems.filter((i) => i.type === 'agency').length,
        commands: catalogItems.filter((i) => i.type === 'command').length,
      }) as Record<IntelligenceCategory, number>,
    [catalogItems],
  );

  const categoriesWithCounts = useMemo(
    () =>
      INTELLIGENCE_CATEGORIES.map((c) => ({
        ...c,
        count: categoryCounts[c.id as IntelligenceCategory],
      })),
    [categoryCounts],
  );

  const isLoading =
    agentsQuery.isLoading ||
    agenciesQuery.isLoading ||
    projectsQuery.isLoading ||
    commandQueries.some((q) => q?.isLoading) ||
    toolQueries.some((q) => q?.isLoading);
  const hasError =
    agentsQuery.isError ||
    agenciesQuery.isError ||
    projectsQuery.isError ||
    commandQueries.some((query) => query?.isError) ||
    toolQueries.some((query) => query?.isError);

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    return catalogItems.find((i) => catalogItemKey(i) === selectedId) ?? null;
  }, [catalogItems, selectedId]);

  const gridItems = useMemo(() => categoryFilteredItems.map(toGridItem), [categoryFilteredItems]);
  const title = categoryTitle(category);

  if (selectedItem) {
    if (readOnly) {
      return (
        <ContentShell
          breadcrumbs={['Console', 'Intelligence', selectedItem.name]}
          title={selectedItem.name}
          description={uiText('console.read.only.catalog.to.edit.or.run.open.it.4634ab')}
          headerActions={<ConsoleBackButton onClick={() => setSelectedId(null)} />}
          icon={typeIcon(selectedItem.type)}
        >
          <IntelligenceDetailPanel item={selectedItem} />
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
          ariaLabel={uiText('console.intelligence.categories.237912')}
        />
        <ContentShell
          breadcrumbs={['Console', 'Intelligence', selectedItem.name]}
          title={selectedItem.name}
          description={`${typeLabel(selectedItem.type)} · ${selectedItem.projectName ?? uiText('console.no.project.ef1fd8')}`}
          icon={typeIcon(selectedItem.type)}
          headerActions={<ConsoleBackButton onClick={() => setSelectedId(null)} />}
        >
          <IntelligenceDetailPanel item={selectedItem} />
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
        ariaLabel={uiText('console.intelligence.categories.237912')}
      />
      <ContentShell
        breadcrumbs={['Console', 'Intelligence', title]}
        title={title}
        description={uiText('console.browse.agents.agencies.commands.and.custom.tools.each.resource.4f4153')}
        icon="Agents"
      >
        <ConsoleCatalogGrid
          items={category === 'by-project' ? undefined : gridItems}
          sections={category === 'by-project' ? projectSections : undefined}
          isLoading={isLoading}
          errorMessage={hasError ? uiText('console.could.not.load.the.intelligence.catalog.f7c852') : null}
          emptyTitle={uiText('console.no.items.found.ea7cf0')}
          emptyDescription={uiText('console.create.agents.agencies.commands.or.tools.in.a.project.e04e84')}
          searchPlaceholder={uiText('console.search.agents.agencies.commands.or.tools.26f8ff')}
          searchValue={search}
          onSearchChange={setSearch}
          selectedId={lastSelectedId}
          onItemClick={(id) => {
            setLastSelectedId(id);
            setSelectedId(id);
          }}
          ariaLabel={uiText('console.intelligence.catalog.032176')}
        />
      </ContentShell>
    </WorkspaceShell>
  );
}
