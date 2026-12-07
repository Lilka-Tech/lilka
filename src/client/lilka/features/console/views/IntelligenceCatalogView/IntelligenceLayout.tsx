import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { consoleCatalogTypeBadgeStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type CatalogItem, IntelligenceDetailPanel } from './IntelligenceDetailPanel';
import { Inline } from '@/client/lilka/components/ui/layout';

type CatalogEntityType = 'agent' | 'agency' | 'command' | 'custom-tool' | 'skill';
type TypeFilter = CatalogEntityType | 'all';

const TYPE_FILTERS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: uiText('chat.all.a4114a') },
  { id: 'custom-tool', label: uiText('components.custom.tools.aa3cec') },
  { id: 'agent', label: uiText('components.agents.9930c6') },
  { id: 'agency', label: uiText('components.agencies.24a882') },
  { id: 'command', label: uiText('components.commands.0c3e00') },
  { id: 'skill', label: 'Skills' },
];

function typeLabel(type: CatalogEntityType): string {
  switch (type) {
    case 'agent':
      return uiText('components.agent.354b2d');
    case 'agency':
      return uiText('components.agency.0a20ba');
    case 'command':
      return uiText('components.command.b03980');
    case 'skill':
      return 'Skill';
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
    case 'skill':
      return 'Sparkles';
  }
}

function catalogItemKey(item: Pick<CatalogItem, 'id' | 'type' | 'projectId'>): string {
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
    badges: <span style={consoleCatalogTypeBadgeStyle}>{typeLabel(item.type)}</span>,
  };
}

export function IntelligenceLayout({ readOnly = false }: { readOnly?: boolean } = {}) {
  const catalogUtils = trpc.useUtils();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkillCatalog.useInfiniteQuery(
    { limit: 100, search: search || undefined },
    {
      staleTime: 30_000,
      maxPages: 3,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    },
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = skillsQuery;
  const skills = useMemo(() => skillsQuery.data?.pages.flatMap((page) => page.items) ?? [], [skillsQuery.data]);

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
      const projectId = agent.scopeProjectId ?? null;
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

    for (const skill of skills) {
      const projectId = skill.projectId ?? null;
      const project = projectId ? projectsById.get(projectId) : null;
      items.push({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        type: 'skill',
        projectId,
        projectName: project?.name ?? null,
        projectEmoji: project?.emoji ?? null,
        editable: skill.editable,
        sourceType: skill.sourceType,
        fileCount: skill.fileCount,
      });
    }

    return items;
  }, [agentsQuery.data, agenciesQuery.data, projectsById, projectsQuery.data, commandsByProject, toolQueries, projectIds, skills]);

  const typeCounts = useMemo(
    () => ({
      all: catalogItems.length,
      'custom-tool': catalogItems.filter((i) => i.type === 'custom-tool').length,
      agent: catalogItems.filter((i) => i.type === 'agent').length,
      agency: catalogItems.filter((i) => i.type === 'agency').length,
      command: catalogItems.filter((i) => i.type === 'command').length,
      skill: catalogItems.filter((i) => i.type === 'skill').length,
    }),
    [catalogItems],
  );

  // Single "by project" grouped listing. The type filter (toolbar) narrows the
  // items before grouping; unassigned items fall into a "No project" section.
  const projectSections = useMemo<ConsoleCatalogGridSection[]>(() => {
    const visibleItems = typeFilter === 'all' ? catalogItems : catalogItems.filter((item) => item.type === typeFilter);

    const sections = (projectsQuery.data ?? [])
      .map((project) => ({
        title: project.name,
        items: visibleItems.filter((item) => item.projectId === project.id).map(toGridItem),
      }))
      .filter((section) => section.items.length > 0)
      .sort((a, b) => a.title.localeCompare(b.title));

    const unassignedItems = visibleItems.filter((item) => !item.projectId).map(toGridItem);
    if (unassignedItems.length > 0) {
      sections.push({ title: uiText('console.no.project.ef1fd8'), items: unassignedItems });
    }

    return sections;
  }, [catalogItems, typeFilter, projectsQuery.data]);

  const isLoading =
    agentsQuery.isLoading ||
    agenciesQuery.isLoading ||
    projectsQuery.isLoading ||
    skillsQuery.isLoading ||
    commandQueries.some((q) => q?.isLoading) ||
    toolQueries.some((q) => q?.isLoading);
  const hasError =
    agentsQuery.isError ||
    agenciesQuery.isError ||
    projectsQuery.isError ||
    skillsQuery.isError ||
    commandQueries.some((query) => query?.isError) ||
    toolQueries.some((query) => query?.isError);

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    return catalogItems.find((i) => catalogItemKey(i) === selectedId) ?? null;
  }, [catalogItems, selectedId]);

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
      <ContentShell
        breadcrumbs={['Console', 'Intelligence']}
        title={uiText('console.by.project.0cea9b')}
        description={uiText('console.browse.agents.agencies.commands.and.custom.tools.each.resource.4f4153')}
        icon="Agents"
      >
        {(isLoading || isFetchingNextPage) && !hasError && catalogItems.length > 0 ? <div role="status">{uiText('components.loading.9e0a40')}</div> : null}
        <ConsoleCatalogGrid
          sections={projectSections}
          isLoading={projectsQuery.isLoading || (isLoading && catalogItems.length === 0)}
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
          toolbar={
            <Inline gap={8} wrap align="stretch">
              {TYPE_FILTERS.map((filter) => (
                <Button key={filter.id} variant={typeFilter === filter.id ? 'primary' : 'ghost'} size="sm" onClick={() => setTypeFilter(filter.id)}>
                  {filter.label} · {typeCounts[filter.id]}
                </Button>
              ))}
            </Inline>
          }
        />
        <Button variant="ghost" onClick={() => void catalogUtils.skillRouter.querySkillCatalog.reset({ limit: 100, search: search || undefined })}>
          {uiText('performance.catalog.first.page')}
        </Button>
        {hasNextPage && (
          <Button variant="ghost" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {uiText('performance.catalog.next.page')}
          </Button>
        )}
      </ContentShell>
    </WorkspaceShell>
  );
}
