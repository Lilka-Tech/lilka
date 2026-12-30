import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { Inline } from '@/client/lilka/components/ui/layout';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { consoleCatalogHighlightBadgeStyle, consoleCatalogTypeBadgeStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { type ConsoleToolOrigin, useConsoleIntelligenceInventory } from '@/client/lilka/features/console/hooks/useConsoleIntelligenceInventory';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type CatalogEntityType, type CatalogItem, IntelligenceDetailPanel } from './IntelligenceDetailPanel';
import styles from './IntelligenceLayout.module.css';

export type IntelligenceCatalogSection = 'overview' | 'agents' | 'lines' | 'commands' | 'skills';
type TypeFilter = CatalogEntityType | 'all';

const TYPE_FILTERS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: uiText('chat.all.a4114a') },
  { id: 'agent', label: uiText('components.agents.9930c6') },
  { id: 'agency', label: uiText('console.nav.lines') },
  { id: 'command', label: uiText('components.commands.0c3e00') },
  { id: 'skill', label: 'Skills' },
  { id: 'custom-tool', label: uiText('console.tools.1edaef') },
];

const SECTION_ENTITY_MAP: Record<Exclude<IntelligenceCatalogSection, 'overview'>, CatalogEntityType> = {
  agents: 'agent',
  lines: 'agency',
  commands: 'command',
  skills: 'skill',
};

function sectionMeta(section: IntelligenceCatalogSection): { title: string; breadcrumb: string; description: string; icon: IconName } {
  switch (section) {
    case 'agents':
      return {
        title: uiText('components.agents.9930c6'),
        breadcrumb: uiText('components.agents.9930c6'),
        description: uiText('console.agents.description'),
        icon: 'Agents',
      };
    case 'lines':
      return {
        title: uiText('console.nav.lines'),
        breadcrumb: uiText('console.nav.lines'),
        description: uiText('console.lines.description'),
        icon: 'Agency',
      };
    case 'commands':
      return {
        title: uiText('components.commands.0c3e00'),
        breadcrumb: uiText('components.commands.0c3e00'),
        description: uiText('console.commands.description'),
        icon: 'Terminal',
      };
    case 'skills':
      return {
        title: 'Skills',
        breadcrumb: 'Skills',
        description: uiText('console.skills.description'),
        icon: 'Sparkles',
      };
    default:
      return {
        title: uiText('console.nav.overview'),
        breadcrumb: uiText('console.nav.overview'),
        description: uiText('console.overview.description'),
        icon: 'Grid',
      };
  }
}

function typeLabel(type: CatalogEntityType, toolOrigin?: ConsoleToolOrigin): string {
  switch (type) {
    case 'agent':
      return uiText('components.agent.354b2d');
    case 'agency':
      return uiText('console.nav.lines');
    case 'command':
      return uiText('components.command.b03980');
    case 'skill':
      return 'Skill';
    case 'custom-tool':
      if (toolOrigin === 'skill-yaml') return uiText('console.tools.origin.skillYaml');
      if (toolOrigin === 'dotagents') return uiText('console.tools.origin.dotagents');
      return uiText('components.custom.tool.5f4a1e');
  }
}

function typeIcon(type: CatalogEntityType, toolOrigin?: ConsoleToolOrigin): ConsoleCatalogGridItem['icon'] {
  switch (type) {
    case 'agent':
      return 'Agents';
    case 'agency':
      return 'Agency';
    case 'command':
      return 'Terminal';
    case 'custom-tool':
      if (toolOrigin === 'skill-yaml') return 'Sparkles';
      if (toolOrigin === 'dotagents') return 'Tool';
      return 'Bolt';
    case 'skill':
      return 'Sparkles';
  }
}

function catalogItemKey(item: Pick<CatalogItem, 'id' | 'type' | 'projectId'>): string {
  return JSON.stringify([item.type, item.projectId, item.id]);
}

function toGridItem(item: CatalogItem, showTypeBadge: boolean): ConsoleCatalogGridItem {
  const badgeStyle = item.toolOrigin === 'skill-yaml' ? consoleCatalogHighlightBadgeStyle : consoleCatalogTypeBadgeStyle;
  const scopeMeta = item.projectName ? item.projectName : uiText('console.scope.section.global');
  const meta = item.relativePath ? `${scopeMeta} · ${item.relativePath}` : scopeMeta;
  return {
    id: catalogItemKey(item),
    name: item.name,
    description: item.description,
    meta,
    icon: typeIcon(item.type, item.toolOrigin),
    searchableText: `${item.type} ${item.projectName ?? ''} ${item.relativePath ?? ''} ${item.packSlug ?? ''} ${item.skillName ?? ''}`,
    badges: showTypeBadge ? <span style={badgeStyle}>{typeLabel(item.type, item.toolOrigin)}</span> : undefined,
  };
}

export function IntelligenceLayout({ readOnly = false, section = 'overview' }: { readOnly?: boolean; section?: IntelligenceCatalogSection } = {}) {
  const catalogUtils = trpc.useUtils();
  const [prevSection, setPrevSection] = useState(section);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  if (prevSection !== section) {
    setPrevSection(section);
    setSelectedId(null);
    setLastSelectedId(null);
    setSearch('');
    setTypeFilter('all');
  }

  const inventory = useConsoleIntelligenceInventory({ search });
  const {
    agents,
    agencies,
    projects,
    projectsById,
    commandsByProject,
    skills,
    tools,
    skillsQuery,
    agentsQuery,
    agenciesQuery,
    projectsQuery,
    commandQueries,
    isLoadingTools,
    hasToolsError,
  } = inventory;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = skillsQuery;

  const lockedType: CatalogEntityType | null = section === 'overview' ? null : SECTION_ENTITY_MAP[section];
  const activeTypeFilter: TypeFilter = lockedType ?? typeFilter;

  const catalogItems: CatalogItem[] = useMemo(() => {
    const items: CatalogItem[] = [];

    for (const agent of agents) {
      const projectId = agent.scopeProjectId ?? null;
      const project = projectId ? projectsById.get(projectId) : null;
      items.push({
        id: agent.id,
        name: agent.name,
        description: agent.description ?? null,
        type: 'agent',
        agentType: agent.type,
        projectId,
        projectName: project?.name ?? null,
        projectEmoji: project?.emoji ?? null,
      });
    }

    for (const agency of agencies) {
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

    for (const project of projects) {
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

    for (const tool of tools) {
      const project = tool.projectId ? projectsById.get(tool.projectId) : null;
      items.push({
        id: tool.id,
        name: tool.name,
        description: tool.description,
        type: 'custom-tool',
        projectId: tool.projectId,
        projectName: project?.name ?? tool.projectName,
        projectEmoji: project?.emoji ?? null,
        toolOrigin: tool.origin,
        toolScope: tool.scope,
        relativePath: tool.relativePath,
        skillId: tool.skillId,
        skillName: tool.skillName,
        packSlug: tool.packSlug,
        openRef: tool.openRef,
      });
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
  }, [agents, agencies, projects, projectsById, commandsByProject, tools, skills]);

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

  const scopeSections = useMemo<ConsoleCatalogGridSection[]>(() => {
    const visibleItems = activeTypeFilter === 'all' ? catalogItems : catalogItems.filter((item) => item.type === activeTypeFilter);
    const showTypeBadge = section === 'overview';

    const globalItems = visibleItems
      .filter((item) => !item.projectId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((item) => toGridItem(item, showTypeBadge));

    const projectSpecificItems = visibleItems
      .filter((item) => Boolean(item.projectId))
      .sort((a, b) => (a.projectName ?? '').localeCompare(b.projectName ?? '') || a.name.localeCompare(b.name))
      .map((item) => toGridItem(item, showTypeBadge));

    const sectionsList: ConsoleCatalogGridSection[] = [];
    if (globalItems.length > 0) {
      sectionsList.push({
        title: `${uiText('console.scope.section.global')} (${globalItems.length})`,
        items: globalItems,
      });
    }
    if (projectSpecificItems.length > 0) {
      sectionsList.push({
        title: `${uiText('console.scope.section.projectSpecific')} (${projectSpecificItems.length})`,
        items: projectSpecificItems,
      });
    }

    return sectionsList;
  }, [catalogItems, activeTypeFilter, section]);

  const isLoading =
    agentsQuery.isLoading ||
    agenciesQuery.isLoading ||
    projectsQuery.isLoading ||
    skillsQuery.isLoading ||
    commandQueries.some((q) => q?.isLoading) ||
    isLoadingTools;
  const hasError =
    agentsQuery.isError ||
    agenciesQuery.isError ||
    projectsQuery.isError ||
    skillsQuery.isError ||
    commandQueries.some((query) => query?.isError) ||
    hasToolsError;

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    return catalogItems.find((i) => catalogItemKey(i) === selectedId) ?? null;
  }, [catalogItems, selectedId]);

  const scopeSummary = useMemo(() => {
    const visibleItems = activeTypeFilter === 'all' ? catalogItems : catalogItems.filter((item) => item.type === activeTypeFilter);
    const globalCount = visibleItems.filter((item) => !item.projectId).length;
    return {
      total: visibleItems.length,
      global: globalCount,
      projectSpecific: visibleItems.length - globalCount,
    };
  }, [catalogItems, activeTypeFilter]);

  const meta = sectionMeta(section);
  const showSkillPaging = section === 'overview' || section === 'skills';

  if (selectedItem) {
    if (readOnly) {
      return (
        <ContentShell
          breadcrumbs={['Console', uiText('console.nav.group.intelligence'), meta.breadcrumb, selectedItem.name]}
          title={selectedItem.name}
          description={uiText('console.read.only.catalog.to.edit.or.run.open.it.4634ab')}
          headerActions={<ConsoleBackButton onClick={() => setSelectedId(null)} />}
          icon={typeIcon(selectedItem.type, selectedItem.toolOrigin)}
          constrainWidth={false}
        >
          <div className={frame.page}>
            <IntelligenceDetailPanel item={selectedItem} />
          </div>
        </ContentShell>
      );
    }
    return (
      <WorkspaceShell>
        <ContentShell
          breadcrumbs={['Console', uiText('console.nav.group.intelligence'), meta.breadcrumb, selectedItem.name]}
          title={selectedItem.name}
          description={`${typeLabel(selectedItem.type, selectedItem.toolOrigin)} · ${selectedItem.projectName ?? uiText('console.no.project.ef1fd8')}`}
          icon={typeIcon(selectedItem.type, selectedItem.toolOrigin)}
          headerActions={<ConsoleBackButton onClick={() => setSelectedId(null)} />}
          constrainWidth={false}
        >
          <div className={frame.page}>
            <IntelligenceDetailPanel item={selectedItem} />
          </div>
        </ContentShell>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <ContentShell
        breadcrumbs={['Console', uiText('console.nav.group.intelligence'), meta.breadcrumb]}
        title={meta.title}
        description={meta.description}
        icon={meta.icon}
        constrainWidth={false}
      >
        <div className={frame.page}>
          {(isLoading || isFetchingNextPage) && !hasError && catalogItems.length > 0 ? <div role="status">{uiText('components.loading.9e0a40')}</div> : null}
          {section === 'overview' ? (
            <fieldset className={styles.kpiBar} aria-label={uiText('console.nav.overview')}>
              {(
                [
                  ['agent', uiText('components.agents.9930c6')],
                  ['agency', uiText('console.nav.lines')],
                  ['command', uiText('components.commands.0c3e00')],
                  ['skill', 'Skills'],
                  ['custom-tool', uiText('console.tools.1edaef')],
                ] as Array<[CatalogEntityType, string]>
              ).map(([filterId, label]) => {
                const isActive = typeFilter === filterId;
                return (
                  <button
                    key={filterId}
                    type="button"
                    className={`${styles.kpiCell}${isActive ? ` ${styles.kpiCellActive}` : ''}`}
                    aria-pressed={isActive}
                    onClick={() => setTypeFilter(isActive ? 'all' : filterId)}
                  >
                    <span className={styles.kpiLabel}>{label}</span>
                    <span className={styles.kpiValue}>{typeCounts[filterId]}</span>
                  </button>
                );
              })}
            </fieldset>
          ) : (
            <section className={frame.kpiGrid3} aria-label={meta.title}>
              <div className={frame.kpiCard}>
                <div className={frame.kpiLabelRow}>
                  <span className={frame.kpiLabel}>{uiText('console.summary.total')}</span>
                </div>
                <span className={frame.kpiValue}>{scopeSummary.total}</span>
              </div>
              <div className={frame.kpiCard}>
                <div className={frame.kpiLabelRow}>
                  <span className={frame.kpiLabel}>{uiText('console.summary.global')}</span>
                </div>
                <span className={frame.kpiValue}>{scopeSummary.global}</span>
              </div>
              <div className={frame.kpiCard}>
                <div className={frame.kpiLabelRow}>
                  <span className={frame.kpiLabel}>{uiText('console.summary.projectSpecific')}</span>
                </div>
                <span className={frame.kpiValue}>{scopeSummary.projectSpecific}</span>
              </div>
            </section>
          )}
          <ConsoleCatalogGrid
            sections={scopeSections}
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
            ariaLabel={meta.title}
            toolbar={
              section === 'overview' ? (
                <Inline gap={6} wrap align="center">
                  {TYPE_FILTERS.map((filter) => (
                    <Button key={filter.id} variant={typeFilter === filter.id ? 'primary' : 'ghost'} size="sm" onClick={() => setTypeFilter(filter.id)}>
                      {filter.label} · {typeCounts[filter.id]}
                    </Button>
                  ))}
                </Inline>
              ) : undefined
            }
          />
          {showSkillPaging && (skillsQuery.data?.pages.length ?? 0) > 1 ? (
            <Button variant="ghost" onClick={() => void catalogUtils.skillRouter.querySkillCatalog.reset({ limit: 100, search: search || undefined })}>
              {uiText('performance.catalog.first.page')}
            </Button>
          ) : null}
          {showSkillPaging && hasNextPage && (
            <Button variant="ghost" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
              {uiText('performance.catalog.next.page')}
            </Button>
          )}
        </div>
      </ContentShell>
    </WorkspaceShell>
  );
}
