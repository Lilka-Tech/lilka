import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavGroup } from '@/client/lilka/components/shells/ContextNav';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { ModelAliasesDialog } from './components/ModelAliasesDialog';
import { SubscriptionEditorDialog } from './components/SubscriptionEditorDialog';
import { SubscriptionsManagerView } from './components/SubscriptionsManagerView';
import { UsageFiltersBar } from './components/UsageFiltersBar';
import { UsageKpiCards } from './components/UsageKpiCards';
import { UsageModelsTable } from './components/UsageModelsTable';
import { UsageProjectsTable } from './components/UsageProjectsTable';
import { UsageProvidersTable } from './components/UsageProvidersTable';
import { UsageQuotasStrip } from './components/UsageQuotasStrip';
import { UsageTrendChart } from './components/UsageTrendChart';
import { ALL_PROJECTS_ID, SUBSCRIPTIONS_NAV_ID, UNASSIGNED_ID, useUsageDashboardState } from './hooks/useUsageDashboardState';
import styles from './UsageView.module.css';
import { formatRelativeAge, type UsageDashboardData, type UsageProjectItem, type UsageRangePreset } from './usageFormatters';

type UsageDashboardState = ReturnType<typeof useUsageDashboardState>;

const RANGE_OPTIONS: readonly { value: UsageRangePreset; key: string }[] = [
  { value: 'today', key: 'usage.range.today' },
  { value: '7d', key: 'usage.range.7d' },
  { value: '30d', key: 'usage.range.30d' },
  { value: '90d', key: 'usage.range.90d' },
  { value: 'month', key: 'usage.range.month' },
  { value: 'all', key: 'usage.range.all' },
];

function projectNavIcon(project: UsageProjectItem): IconName {
  if (project.isHome || !project.projectId) return 'Chat';
  return project.projectKind === 'external' ? 'Web' : 'FolderOpen';
}

function buildNavGroups(projects: readonly UsageProjectItem[], activeSubscriptionsCount: number): ContextNavGroup[] {
  const overviewGroup: ContextNavGroup = {
    id: 'overview',
    label: uiText('usage.nav.overview'),
    items: [
      {
        id: ALL_PROJECTS_ID,
        label: uiText('usage.nav.allProjects'),
        icon: 'Activity',
        count: projects.length > 0 ? projects.length : undefined,
      },
      {
        id: SUBSCRIPTIONS_NAV_ID,
        label: uiText('usage.nav.subscriptions'),
        icon: 'Dollar',
        count: activeSubscriptionsCount > 0 ? activeSubscriptionsCount : undefined,
      },
    ],
  };

  if (projects.length === 0) return [overviewGroup];

  return [
    overviewGroup,
    {
      id: 'projects',
      label: uiText('usage.nav.byProject'),
      items: projects.map((project) => ({
        id: project.projectId ?? UNASSIGNED_ID,
        label: project.projectName,
        icon: projectNavIcon(project),
        count: project.requests > 0 ? project.requests : undefined,
      })),
    },
  ];
}

function resolveViewHeader(isSubscriptionsView: boolean, activeProjectSummary: UsageProjectItem | null) {
  const rootLabel = uiText('components.usage.and.costs.5fc88f');
  if (isSubscriptionsView) {
    return {
      breadcrumbs: [rootLabel, uiText('usage.nav.subscriptions')],
      title: uiText('usage.nav.subscriptions'),
      description: uiText('usage.description.subscriptions'),
      icon: 'Dollar' as const,
    };
  }
  if (activeProjectSummary) {
    return {
      breadcrumbs: [rootLabel, activeProjectSummary.projectName],
      title: activeProjectSummary.projectName,
      description: uiText('usage.description.project'),
      icon: 'Activity' as const,
    };
  }
  return {
    breadcrumbs: [rootLabel],
    title: rootLabel,
    description: uiText('usage.description.overview'),
    icon: 'Activity' as const,
  };
}

function isDashboardCompletelyEmpty(data: UsageDashboardData | undefined, hasActiveFilters: boolean): boolean {
  if (!data) return true;
  if (hasActiveFilters || data.totals.requests > 0 || data.projects.length > 0) return false;
  return data.quotas.liveQuotas.length === 0 && data.quotas.configuredQuotas.length === 0;
}

function UsageFreshnessBar({ meta }: { meta: UsageDashboardData['meta'] }) {
  const latestSyncMs = meta.syncRuns.reduce<number | null>((latest, run) => {
    if (latest == null || run.lastSyncAtMs > latest) return run.lastSyncAtMs;
    return latest;
  }, null);
  const failedRuns = meta.syncRuns.filter((run) => run.status === 'error');
  const errorTooltip = failedRuns.map((run) => `${run.source}: ${run.errorDetail ?? run.errorCode ?? 'error'}`).join('\n');

  return (
    <div className={styles.metaBar}>
      <span className={styles.metaText}>
        <Icon name="Clock" size="sm" />
        <span>
          {uiText('usage.meta.summary', {
            from: meta.fromDay ?? '…',
            to: meta.toDay,
            models: meta.openRouterCatalog.modelCount,
            synced: formatRelativeAge(latestSyncMs),
          })}
        </span>
      </span>
      {failedRuns.length > 0 ? (
        <span className={styles.metaError} title={errorTooltip}>
          <Icon name="TriangleAlert" size="sm" />
          <span>{uiText('usage.meta.syncErrors', { count: failedRuns.length })}</span>
        </span>
      ) : null}
    </div>
  );
}

function BackToAllProjectsButton({ activeNavId, onSelectNav }: { activeNavId: string; onSelectNav: (nextId: string) => void }) {
  if (activeNavId === ALL_PROJECTS_ID) return null;
  return (
    <div>
      <Button size="sm" variant="ghost" onClick={() => onSelectNav(ALL_PROJECTS_ID)}>
        {uiText('usage.backToAllProjects')}
      </Button>
    </div>
  );
}

function UsageHeaderActions({
  range,
  isSubscriptionsView,
  isSyncPending,
  onSelectRange,
  onOpenAliases,
  onOpenSubscriptions,
  onSyncNow,
}: {
  range: UsageRangePreset;
  isSubscriptionsView: boolean;
  isSyncPending: boolean;
  onSelectRange: (next: UsageRangePreset) => void;
  onOpenAliases: () => void;
  onOpenSubscriptions: () => void;
  onSyncNow: () => void;
}) {
  return (
    <div className={styles.headerActions}>
      <fieldset className={styles.rangeGroup} aria-label={uiText('usage.periodAria')}>
        {RANGE_OPTIONS.map((option) => {
          const active = range === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              className={active ? `${styles.rangeBtn} ${styles.rangeBtnActive}` : styles.rangeBtn}
              onClick={() => onSelectRange(option.value)}
            >
              {uiText(option.key)}
            </button>
          );
        })}
      </fieldset>
      <div className={styles.actionButtons}>
        <Button size="sm" variant="ghost" leftIcon={<Icon name="Sliders" size="sm" />} onClick={onOpenAliases}>
          {uiText('usage.actions.aliases')}
        </Button>
        <Button size="sm" variant={isSubscriptionsView ? 'accent' : 'ghost'} leftIcon={<Icon name="Dollar" size="sm" />} onClick={onOpenSubscriptions}>
          {uiText('usage.actions.subscriptions')}
        </Button>
        <Button
          size="sm"
          variant="default"
          disabled={isSyncPending}
          leftIcon={<Icon name="Refresh" size="sm" className={isSyncPending ? styles.spinIcon : undefined} />}
          onClick={onSyncNow}
        >
          {isSyncPending ? uiText('usage.actions.syncing') : uiText('usage.actions.sync')}
        </Button>
      </div>
    </div>
  );
}

function UsageEmptyDashboard({ data, state }: { data: UsageDashboardData | undefined; state: UsageDashboardState }) {
  const syncLabel = state.syncMutation.isPending ? uiText('usage.actions.syncing') : uiText('usage.actions.sync');
  return (
    <Stack gap={16}>
      {data ? <UsageFreshnessBar meta={data.meta} /> : null}
      <BackToAllProjectsButton activeNavId={state.activeNavId} onSelectNav={state.selectNav} />
      <EmptyState
        icon="Activity"
        title={uiText('console.no.recorded.usage.1d1560')}
        description={uiText('usage.emptyDescription')}
        density="inline"
        actions={[{ label: syncLabel, variant: 'primary', onClick: state.syncNow }]}
      />
      <UsageQuotasStrip
        liveQuotas={[]}
        configuredQuotas={[]}
        savingsBySubscription={[]}
        hasAnySubscriptions={state.subscriptions.length > 0}
        onConfigureSubscriptions={() => state.selectNav(SUBSCRIPTIONS_NAV_ID)}
      />
    </Stack>
  );
}

function UsagePopulatedDashboard({ data, state }: { data: UsageDashboardData; state: UsageDashboardState }) {
  return (
    <Stack gap={16}>
      <UsageFreshnessBar meta={data.meta} />

      <UsageQuotasStrip
        liveQuotas={data.quotas.liveQuotas}
        configuredQuotas={data.quotas.configuredQuotas}
        savingsBySubscription={data.savings.bySubscription}
        hasAnySubscriptions={state.subscriptions.length > 0}
        onConfigureSubscriptions={() => state.selectNav(SUBSCRIPTIONS_NAV_ID)}
        onEditSubscription={state.openEditSubscriptionById}
      />

      <UsageFiltersBar
        granularity={state.granularity}
        onGranularityChange={state.setGranularity}
        billingCategory={state.billingCategory}
        onBillingCategoryChange={state.setBillingCategory}
        origin={state.origin}
        onOriginChange={state.setOrigin}
        providerFilter={state.providerFilter}
        onProviderFilterChange={state.setProviderFilter}
        availableProviders={data.availableProviders}
      />

      <UsageKpiCards totals={data.totals} savings={data.savings} comparison={data.comparison} />

      <BackToAllProjectsButton activeNavId={state.activeNavId} onSelectNav={state.selectNav} />

      {data.totals.requests === 0 ? (
        <EmptyState
          icon="Activity"
          title={uiText('usage.noRecordsForFilterTitle')}
          description={uiText('usage.noRecordsForFilterDescription')}
          density="inline"
        />
      ) : (
        <>
          <UsageTrendChart series={data.series} metric={state.chartMetric} onMetricChange={state.setChartMetric} />

          {state.activeNavId === ALL_PROJECTS_ID && data.projects.length > 0 ? (
            <UsageProjectsTable projects={data.projects} onSelectProject={state.selectNav} />
          ) : null}

          <UsageProvidersTable providers={data.providers} />

          <UsageModelsTable models={data.models} onMapAlias={state.openAliasesDialog} />
        </>
      )}
    </Stack>
  );
}

function UsageMainContent({ isSubscriptionsView, state }: { isSubscriptionsView: boolean; state: UsageDashboardState }) {
  if (isSubscriptionsView) {
    return <SubscriptionsManagerView onCreateNew={state.openCreateSubscription} onEdit={state.openEditSubscription} onChanged={state.invalidateUsage} />;
  }

  const { dashboardQuery } = state;
  if (dashboardQuery.isLoading) {
    return <InlineStatus compact>{uiText('console.loading.recorded.usage.cb8e33')}</InlineStatus>;
  }

  if (dashboardQuery.isError) {
    return (
      <InlineStatus tone="error">
        {uiText('console.could.not.load.usage.652e8c')}{' '}
        <button type="button" onClick={() => void dashboardQuery.refetch()}>
          {uiText('harness.implementation.ui.01')}
        </button>
        <details>
          <summary>{uiText('harness.implementation.ui.23')}</summary>
          <pre className={styles.errorDetail}>{dashboardQuery.error?.message}</pre>
        </details>
      </InlineStatus>
    );
  }

  const data = dashboardQuery.data;
  if (!data || isDashboardCompletelyEmpty(data, state.hasActiveFilters)) {
    return <UsageEmptyDashboard data={data} state={state} />;
  }

  return <UsagePopulatedDashboard data={data} state={state} />;
}

/**
 * Top-level Usage & Costs surface tracking metered API spend, API-equivalent value,
 * subscription/enterprise savings, live & configured quotas, and per-project / provider / model breakdowns.
 */
export function UsageView({ selectedProject, onSelectProject }: { selectedProject?: string; onSelectProject?: (next: string | undefined) => void }) {
  const state = useUsageDashboardState({ selectedProject, onSelectProject });
  const { activeNavId, activeProjectSummary, activeSubscriptionsCount, dashboardQuery } = state;

  const projects = useMemo(() => dashboardQuery.data?.projects ?? [], [dashboardQuery.data?.projects]);
  const isSubscriptionsView = activeNavId === SUBSCRIPTIONS_NAV_ID;
  const navGroups = useMemo(() => buildNavGroups(projects, activeSubscriptionsCount), [projects, activeSubscriptionsCount]);
  const header = resolveViewHeader(isSubscriptionsView, activeProjectSummary);

  return (
    <div className={styles.rootRow}>
      <ContextNav groups={navGroups} activeId={activeNavId} onSelect={state.selectNav} ariaLabel={uiText('usage.nav.aria')} variant="explorer" />
      <ContentShell
        breadcrumbs={header.breadcrumbs}
        title={header.title}
        description={header.description}
        icon={header.icon}
        headerActions={
          <UsageHeaderActions
            range={state.range}
            isSubscriptionsView={isSubscriptionsView}
            isSyncPending={state.syncMutation.isPending}
            onSelectRange={state.setRange}
            onOpenAliases={() => state.openAliasesDialog(null)}
            onOpenSubscriptions={() => state.selectNav(SUBSCRIPTIONS_NAV_ID)}
            onSyncNow={state.syncNow}
          />
        }
      >
        <UsageMainContent isSubscriptionsView={isSubscriptionsView} state={state} />
      </ContentShell>

      <SubscriptionEditorDialog
        open={state.subEditorOpen}
        onClose={state.closeSubEditor}
        editing={state.editingSubscription}
        initialPresetId={state.initialPresetId}
        initialSuggestion={state.initialSuggestion}
        onSaved={state.invalidateUsage}
      />

      <ModelAliasesDialog
        open={state.aliasesDialogOpen}
        onClose={state.closeAliasesDialog}
        prefillPattern={state.aliasPrefillPattern}
        onSaved={state.invalidateUsage}
      />
    </div>
  );
}
