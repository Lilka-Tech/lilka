import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import {
  type ConsoleToolItem,
  type ConsoleToolOrigin,
  SCOPE_PRECEDENCE_RANK,
  useConsoleIntelligenceInventory,
} from '@/client/lilka/features/console/hooks/useConsoleIntelligenceInventory';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConsoleToolsView.module.css';

type OriginFilter = 'all' | 'dotagents' | 'skill-yaml';

function originLabel(origin: ConsoleToolOrigin): string {
  if (origin === 'skill-yaml') return uiText('console.tools.origin.skillYaml');
  if (origin === 'custom') return uiText('console.tools.origin.custom');
  return uiText('console.tools.origin.dotagents');
}

function scopeLabel(scope: ConsoleToolItem['scope']): string {
  if (scope === 'subproject') return uiText('console.tools.scope.subproject');
  if (scope === 'project') return uiText('console.tools.scope.project');
  return uiText('console.tools.scope.user');
}

function toolIcon(origin: ConsoleToolOrigin): IconName {
  if (origin === 'skill-yaml') return 'Sparkles';
  if (origin === 'custom') return 'Bolt';
  return 'Tool';
}

function toGridItem(tool: ConsoleToolItem): ConsoleCatalogGridItem {
  const originClass = tool.origin === 'skill-yaml' ? `${styles.originBadge} ${styles.originBadgeSkill}` : styles.originBadge;
  const metaSegments = [
    tool.origin === 'skill-yaml' && tool.skillName ? tool.skillName : tool.packSlug,
    tool.runtime,
    tool.subprojectPath ? tool.subprojectPath : null,
  ].filter(Boolean);

  return {
    id: tool.id,
    name: tool.name,
    description: tool.description,
    meta: metaSegments.join(' · ') || tool.relativePath,
    icon: toolIcon(tool.origin),
    searchableText: `${tool.slug} ${tool.packSlug ?? ''} ${tool.skillName ?? ''} ${tool.relativePath} ${tool.projectName ?? ''} ${tool.subprojectPath ?? ''} ${tool.tags.join(' ')}`,
    badges: (
      <>
        <span className={originClass}>{originLabel(tool.origin)}</span>
        {tool.overridesGlobal ? <span className={`${styles.originBadge} ${styles.originBadgeSubtle}`}>{uiText('console.tools.overrideBadge')}</span> : null}
        {tool.overriddenByProject ? (
          <span className={`${styles.originBadge} ${styles.originBadgeSubtle}`}>{uiText('console.tools.overriddenBadge')}</span>
        ) : null}
      </>
    ),
  };
}

function ToolDetailView({ tool, onBack }: { tool: ConsoleToolItem; onBack: () => void }) {
  const navigate = useNavigate();

  const handleOpenInProject = () => {
    if (!tool.projectId) return;
    if (tool.origin === 'skill-yaml') {
      const query = tool.skillId ? `?skill=${encodeURIComponent(tool.skillId)}` : '';
      navigate(`/projects/${tool.projectId}/harness/resources/skills${query}`);
      return;
    }
    if (tool.openRef) {
      navigate(`/projects/${tool.projectId}/harness/resources/tools/${encodeURIComponent(tool.openRef)}/overview`);
      return;
    }
    navigate(`/projects/${tool.projectId}/harness/resources/tools`);
  };

  const originClass = tool.origin === 'skill-yaml' ? `${styles.originBadge} ${styles.originBadgeSkill}` : styles.originBadge;

  return (
    <ContentShell
      breadcrumbs={['Console', uiText('console.nav.group.intelligence'), uiText('console.tools.1edaef'), tool.name]}
      title={tool.name}
      description={`${originLabel(tool.origin)} · ${tool.projectName ?? uiText('console.no.project.ef1fd8')}`}
      icon={toolIcon(tool.origin)}
      headerActions={<ConsoleBackButton onClick={onBack} />}
    >
      <div className={styles.detailStack}>
        <section className={styles.detailCard}>
          <div className={styles.detailHeader}>
            <Icon name={toolIcon(tool.origin)} size="md" />
            <h2 className={styles.detailTitle}>{tool.name}</h2>
            <span className={originClass}>{originLabel(tool.origin)}</span>
            <Chip>{scopeLabel(tool.scope)}</Chip>
            {tool.readOnly ? <Chip>{uiText('console.tools.readOnly')}</Chip> : null}
            {tool.requiresApproval ? <Chip tone="run">{uiText('console.tools.requiresApproval')}</Chip> : null}
          </div>

          {tool.description ? <p className={styles.detailDescription}>{tool.description}</p> : null}

          <div className={styles.metaGrid}>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.hooks.scopeLabel')}</span>
              <span className={styles.metaValue}>
                {scopeLabel(tool.scope)}
                {tool.projectName ? ` · ${tool.projectName}` : ` · ${uiText('console.no.project.ef1fd8')}`}
                {tool.subprojectPath ? ` / ${tool.subprojectPath}` : ''}
              </span>
            </div>
            <div className={styles.metaField}>
              <span className={styles.metaLabel}>{uiText('console.tools.pathLabel')}</span>
              <span className={styles.metaMono}>{tool.relativePath}</span>
            </div>
            {tool.packSlug ? (
              <div className={styles.metaField}>
                <span className={styles.metaLabel}>{uiText('console.tools.packLabel')}</span>
                <span className={styles.metaMono}>{tool.packSlug}</span>
              </div>
            ) : null}
            {tool.skillName ? (
              <div className={styles.metaField}>
                <span className={styles.metaLabel}>{uiText('console.tools.skillLabel')}</span>
                <span className={styles.metaMono}>{tool.skillName}</span>
              </div>
            ) : null}
            {tool.runtime ? (
              <div className={styles.metaField}>
                <span className={styles.metaLabel}>{uiText('console.tools.runtimeLabel')}</span>
                <span className={styles.metaMono}>{tool.runtime}</span>
              </div>
            ) : null}
            {tool.script ? (
              <div className={styles.metaField}>
                <span className={styles.metaLabel}>{uiText('console.tools.scriptLabel')}</span>
                <span className={styles.metaMono}>{tool.script}</span>
              </div>
            ) : null}
          </div>

          {tool.tags.length > 0 ? (
            <div className={styles.tagsRow}>
              {tool.tags.map((tag) => (
                <Chip key={tag}>{tag}</Chip>
              ))}
            </div>
          ) : null}

          {tool.projectId ? (
            <div className={styles.actionsRow}>
              <Button size="sm" variant="default" onClick={handleOpenInProject}>
                <Icon name="Arrow" size="sm" />
                {uiText('console.open.in.project.c56e97')}
              </Button>
            </div>
          ) : null}
        </section>

        {tool.source ? (
          <section className={styles.sourcePanel}>
            <div className={styles.sourceHeader}>
              <Text as="span" size={11} weight={600} tone="muted">
                {uiText('console.tools.sourcePreview')}
              </Text>
              <span className={styles.metaMono}>{tool.relativePath}</span>
            </div>
            <pre className={styles.sourceCode}>
              <code>{tool.source}</code>
            </pre>
          </section>
        ) : null}
      </div>
    </ContentShell>
  );
}

export function ConsoleToolsView() {
  const { tools, isLoadingTools, hasToolsError } = useConsoleIntelligenceInventory();
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  const originCounts = useMemo(
    () => ({
      all: tools.length,
      dotagents: tools.filter((tool) => tool.origin !== 'skill-yaml').length,
      'skill-yaml': tools.filter((tool) => tool.origin === 'skill-yaml').length,
    }),
    [tools],
  );

  const filteredTools = useMemo(() => {
    if (originFilter === 'all') return tools;
    if (originFilter === 'skill-yaml') return tools.filter((tool) => tool.origin === 'skill-yaml');
    return tools.filter((tool) => tool.origin !== 'skill-yaml');
  }, [originFilter, tools]);

  // Group strictly by scope precedence: Subproject > Project > User (No project).
  const sections = useMemo<ConsoleCatalogGridSection[]>(() => {
    const grouped = new Map<string, { rank: number; title: string; items: ConsoleToolItem[] }>();

    for (const tool of filteredTools) {
      let key: string;
      let title: string;
      if (tool.scope === 'subproject') {
        const prefix = tool.projectName ?? uiText('console.tools.scope.project');
        title = `${prefix} / ${tool.subprojectPath ?? uiText('console.tools.scope.subproject')}`;
        key = `0:${title}`;
      } else if (tool.scope === 'project' && tool.projectId) {
        title = tool.projectName ?? tool.projectId;
        key = `1:${title}`;
      } else {
        title = uiText('console.no.project.ef1fd8');
        key = '2:user';
      }

      const existing = grouped.get(key);
      if (existing) {
        existing.items.push(tool);
      } else {
        grouped.set(key, {
          rank: SCOPE_PRECEDENCE_RANK[tool.scope],
          title,
          items: [tool],
        });
      }
    }

    return [...grouped.values()]
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.title.localeCompare(b.title);
      })
      .map((entry) => ({
        title: entry.title,
        items: entry.items.map(toGridItem),
      }));
  }, [filteredTools]);

  const selectedTool = useMemo(() => (selectedId ? (tools.find((tool) => tool.id === selectedId) ?? null) : null), [selectedId, tools]);

  if (selectedTool) {
    return <ToolDetailView tool={selectedTool} onBack={() => setSelectedId(null)} />;
  }

  return (
    <ContentShell
      breadcrumbs={['Console', uiText('console.nav.group.intelligence'), uiText('console.tools.1edaef')]}
      title={uiText('console.tools.1edaef')}
      description={uiText('console.tools.description')}
      icon="Tool"
    >
      <ConsoleCatalogGrid
        sections={sections}
        isLoading={isLoadingTools && tools.length === 0}
        errorMessage={hasToolsError ? uiText('console.could.not.load.the.intelligence.catalog.f7c852') : null}
        emptyTitle={uiText('console.tools.emptyTitle')}
        emptyDescription={uiText('console.tools.emptyDescription')}
        searchPlaceholder={uiText('console.tools.searchPlaceholder')}
        searchValue={search}
        onSearchChange={setSearch}
        selectedId={lastSelectedId}
        onItemClick={(id) => {
          setLastSelectedId(id);
          setSelectedId(id);
        }}
        ariaLabel={uiText('console.tools.1edaef')}
        toolbar={
          <Inline gap={6} wrap align="center">
            <Button size="sm" variant={originFilter === 'all' ? 'primary' : 'ghost'} onClick={() => setOriginFilter('all')}>
              {uiText('console.tools.filter.all')} · {originCounts.all}
            </Button>
            <Button size="sm" variant={originFilter === 'dotagents' ? 'primary' : 'ghost'} onClick={() => setOriginFilter('dotagents')}>
              {uiText('console.tools.filter.dotagents')} · {originCounts.dotagents}
            </Button>
            <Button size="sm" variant={originFilter === 'skill-yaml' ? 'primary' : 'ghost'} onClick={() => setOriginFilter('skill-yaml')}>
              {uiText('console.tools.filter.skillYaml')} · {originCounts['skill-yaml']}
            </Button>
          </Inline>
        }
      />
    </ContentShell>
  );
}
