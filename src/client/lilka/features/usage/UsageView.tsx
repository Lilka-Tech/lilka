import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './UsageView.module.css';

type RangeOption = 7 | 30 | 90 | null;

const RANGE_OPTIONS: readonly { value: RangeOption; label: string }[] = [
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' },
  { value: null, label: 'Todo o período' },
];

const ALL_PROJECTS_ID = '__all__';
const UNASSIGNED_ID = '__unassigned__';

/**
 * Top-level Usage & Costs surface (at the same level as Console & Projects),
 * tracking calls, hook invocations, tokens and recorded USD costs separated per project.
 */
export function UsageView({ selectedProject, onSelectProject }: { selectedProject?: string; onSelectProject?: (next: string | undefined) => void }) {
  const [internalNavId, setInternalNavId] = useState<string>(selectedProject || ALL_PROJECTS_ID);
  const [rangeDays, setRangeDays] = useState<RangeOption>(30);

  const activeNavId = selectedProject ?? internalNavId;
  const selectNav = (nextId: string) => {
    setInternalNavId(nextId);
    onSelectProject?.(nextId === ALL_PROJECTS_ID ? undefined : nextId);
  };

  const queryInput = useMemo(() => {
    if (activeNavId === ALL_PROJECTS_ID) return { scope: 'all' as const, rangeDays };
    if (activeNavId === UNASSIGNED_ID) return { scope: 'unassigned' as const, rangeDays };
    return { scope: 'project' as const, projectId: activeNavId, rangeDays };
  }, [activeNavId, rangeDays]);

  const usage = trpc.modelRouter.queryAiUsage.useQuery(queryInput, {
    refetchInterval: 30_000,
  });
  const projects = usage.data?.projects ?? [];

  const navGroups = useMemo(() => {
    const projectItems = projects.map((project) => ({
      id: project.projectId ?? UNASSIGNED_ID,
      label: project.projectName,
      icon: (project.isHome || !project.projectId ? 'Chat' : 'FolderOpen') as 'Chat' | 'FolderOpen',
      badge: project.pricedCalls > 0 && project.costUsd != null ? formatUsd(project.costUsd) : `${project.calls}`,
    }));
    return [
      {
        id: 'overview',
        label: 'Visão Geral',
        items: [
          {
            id: ALL_PROJECTS_ID,
            label: 'Todos os projetos',
            icon: 'Activity' as const,
            badge: projects.length > 0 ? `${projects.length}` : undefined,
          },
        ],
      },
      ...(projectItems.length > 0
        ? [
            {
              id: 'projects',
              label: 'Por projeto',
              items: projectItems,
            },
          ]
        : []),
    ];
  }, [projects]);

  const activeProjectSummary = useMemo(() => {
    if (activeNavId === ALL_PROJECTS_ID) return null;
    if (activeNavId === UNASSIGNED_ID) return projects.find((project) => !project.projectId) ?? null;
    return projects.find((project) => project.projectId === activeNavId) ?? null;
  }, [activeNavId, projects]);

  const title = activeProjectSummary ? activeProjectSummary.projectName : uiText('components.usage.and.costs.5fc88f');
  const description = activeProjectSummary
    ? 'Consumo de modelos, chamadas de hooks, tokens e custos atribuídos exclusivamente a este projeto.'
    : 'Acompanhamento de chamadas, tokens e custos separados por projeto, provider e modelo.';

  return (
    <div className={styles.rootRow}>
      <ContextNav groups={navGroups} activeId={activeNavId} onSelect={selectNav} ariaLabel="Projetos em Uso e Custos" variant="explorer" />
      <ContentShell
        breadcrumbs={
          activeProjectSummary ? [uiText('components.usage.and.costs.5fc88f'), activeProjectSummary.projectName] : [uiText('components.usage.and.costs.5fc88f')]
        }
        title={title}
        description={description}
        icon="Activity"
        headerActions={
          <fieldset className={styles.rangeGroup} aria-label={uiText('usage.periodAria')}>
            {RANGE_OPTIONS.map((option) => {
              const active = rangeDays === option.value;
              return (
                <button
                  key={option.label}
                  type="button"
                  className={active ? `${styles.rangeBtn} ${styles.rangeBtnActive}` : styles.rangeBtn}
                  onClick={() => setRangeDays(option.value)}
                >
                  {option.label}
                </button>
              );
            })}
          </fieldset>
        }
      >
        {usage.isLoading ? (
          <InlineStatus compact>{uiText('console.loading.recorded.usage.cb8e33')}</InlineStatus>
        ) : usage.isError ? (
          <InlineStatus tone="error">
            {uiText('console.could.not.load.usage.652e8c')}{' '}
            <button type="button" onClick={() => void usage.refetch()}>
              {uiText('harness.implementation.ui.01')}
            </button>
            <details>
              <summary>{uiText('harness.implementation.ui.23')}</summary>
              <pre className={styles.errorDetail}>{usage.error?.message}</pre>
            </details>
          </InlineStatus>
        ) : !usage.data || (usage.data.calls === 0 && projects.length === 0) ? (
          <EmptyState icon="Activity" title={uiText('console.no.recorded.usage.1d1560')} description={uiText('usage.emptyDescription')} density="inline" />
        ) : (
          <Stack gap={16}>
            <InlineStatus>{uiText('qa.usage.coverage')}</InlineStatus>

            <section className={styles.summary} aria-label={uiText('console.ai.usage.summary.33f38c')}>
              <Metric label={uiText('components.calls.c85faf')} value={formatNumber(usage.data.calls)} />
              <Metric label={uiText('console.hook.calls')} value={formatNumber(usage.data.hookCalls)} />
              <Metric label={uiText('console.input.tokens.c4cc97')} value={formatCompactNumber(usage.data.inputTokens)} />
              <Metric label={uiText('console.output.tokens.ba01b3')} value={formatCompactNumber(usage.data.outputTokens)} />
              <Metric label={uiText('components.total.tokens.466f2e')} value={formatCompactNumber(usage.data.totalTokens)} />
              <Metric label={uiText('components.recorded.cost.8cad95')} value={formatCost(usage.data)} />
              <Metric label={uiText('components.local.calls.7005a2')} value={formatNumber(usage.data.localCalls)} />
              <Metric label={uiText('console.no.price.6a7668')} value={formatNumber(usage.data.unpricedCalls)} />
            </section>

            {activeNavId === ALL_PROJECTS_ID && projects.length > 0 ? (
              <Card
                title={uiText('usage.byProjectTitle')}
                subtitle={`${projects.length} ${projects.length === 1 ? 'projeto com registros' : 'projetos com registros'} — clique em um projeto para filtrar providers e modelos`}
                pad={false}
              >
                <div className={styles.tableScroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr className={styles.headRow}>
                        <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('agents.cognitive.project')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.calls.c85faf')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('console.hook.calls')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.modelsColumn')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.input.73f831')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.output.70db5e')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.totalColumn')}</th>
                        <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.cost.3f2c8b')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((project) => {
                        const targetId = project.projectId ?? UNASSIGNED_ID;
                        return (
                          <tr key={targetId} className={styles.projectRow} onClick={() => selectNav(targetId)}>
                            <td className={`${styles.cell} ${styles.cellModel}`}>
                              <button type="button" className={styles.projectBtn} onClick={() => selectNav(targetId)}>
                                <span>{project.projectName}</span>
                                {project.isHome || !project.projectId ? <Chip tone="default">{uiText('home.title')}</Chip> : null}
                              </button>
                            </td>
                            <td className={styles.cell}>{formatNumber(project.calls)}</td>
                            <td className={styles.cell}>{formatNumber(project.hookCalls)}</td>
                            <td className={styles.cell}>{formatNumber(project.modelCount)}</td>
                            <td className={styles.cell}>{formatCompactNumber(project.inputTokens)}</td>
                            <td className={styles.cell}>{formatCompactNumber(project.outputTokens)}</td>
                            <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCompactNumber(project.totalTokens)}</td>
                            <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCost(project)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : activeNavId !== ALL_PROJECTS_ID ? (
              <div>
                <Button size="sm" variant="ghost" onClick={() => selectNav(ALL_PROJECTS_ID)}>
                  {uiText('usage.backToAllProjects')}
                </Button>
              </div>
            ) : null}

            {usage.data.calls === 0 ? (
              <EmptyState
                icon="Activity"
                title={uiText('usage.noRecordsForFilterTitle')}
                description={uiText('usage.noRecordsForFilterDescription')}
                density="inline"
              />
            ) : (
              usage.data.providers.map((provider) => (
                <Card
                  key={provider.providerId ?? provider.providerName}
                  title={provider.providerName}
                  subtitle={uiText('console.calls.tokens.13abaf', {
                    value0: formatNumber(provider.calls),
                    value1: formatCompactNumber(provider.totalTokens),
                  })}
                  pad={false}
                >
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr className={styles.headRow}>
                          <th className={`${styles.cell} ${styles.headCellLeft}`}>{uiText('console.model.b3a01b')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.calls.c85faf')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.input.73f831')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.output.70db5e')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.cacheColumn')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.reasoning.b25905')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('usage.totalColumn')}</th>
                          <th className={`${styles.cell} ${styles.headCell}`}>{uiText('components.cost.3f2c8b')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {provider.models.map((model) => (
                          <tr key={model.modelId ?? model.modelName}>
                            <td className={`${styles.cell} ${styles.cellModel}`}>
                              <span className={`lk-mono ${styles.modelName}`}>{model.modelName}</span>
                            </td>
                            <td className={styles.cell}>{formatNumber(model.calls)}</td>
                            <td className={styles.cell}>{formatCompactNumber(model.inputTokens)}</td>
                            <td className={styles.cell}>{formatCompactNumber(model.outputTokens)}</td>
                            <td className={styles.cell}>{formatCompactNumber(model.cachedInputTokens)}</td>
                            <td className={styles.cell}>{formatCompactNumber(model.reasoningTokens)}</td>
                            <td className={`${styles.cell} ${styles.cellStrong}`}>{formatCompactNumber(model.totalTokens)}</td>
                            <td className={styles.cell}>{formatCost(model)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ))
            )}
          </Stack>
        )}
      </ContentShell>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.metric}>
      <Text as="span" tone="muted" className={styles.metricLabel}>
        {label}
      </Text>
      <Text as="strong" size={15} className={styles.metricValue}>
        {value}
      </Text>
    </div>
  );
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat(UI_LOCALE).format(value);
}

function formatCompactNumber(value: number | null): string {
  if (value == null) return uiText('console.unavailable.3599af');
  return new Intl.NumberFormat(UI_LOCALE, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: value < 0.01 ? 4 : 2,
    maximumFractionDigits: 4,
  }).format(value);
}

function formatCost(value: { costUsd: number | null; localCalls: number; pricedCalls: number; unpricedCalls: number }): string {
  if (value.unpricedCalls > 0 || value.costUsd == null) return uiText('console.unavailable.3599af');
  if (value.pricedCalls > 0) return formatUsd(value.costUsd);
  if (value.localCalls > 0) return 'Local';
  return '—';
}
