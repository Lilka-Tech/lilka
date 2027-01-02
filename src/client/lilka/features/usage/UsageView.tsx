import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavGroup } from '@/client/lilka/components/shells/ContextNav';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { ModelAliasesDialog } from './components/ModelAliasesDialog';
import { SubscriptionEditorDialog } from './components/SubscriptionEditorDialog';
import { SubscriptionsManagerView } from './components/SubscriptionsManagerView';
import { UsageKpiCards } from './components/UsageKpiCards';
import { UsageProjectsTable } from './components/UsageProjectsTable';
import { UsageProvidersTable } from './components/UsageProvidersTable';
import { UsageTopBar } from './components/UsageTopBar';
import { UsageTrendChart } from './components/UsageTrendChart';
import { SUBSCRIPTIONS_NAV_ID, USAGE_NAV_ID, type UsageScopeSelection, useUsageDashboardState } from './hooks/useUsageDashboardState';
import styles from './UsageView.module.css';
import type { UsageProjectItem } from './usageFormatters';

type UsageDashboardState = ReturnType<typeof useUsageDashboardState>;

function buildNavGroups(configuredProjects: readonly UsageProjectItem[], activeSubscriptionsCount: number): ContextNavGroup[] {
  const overviewGroup: ContextNavGroup = {
    id: 'overview',
    label: uiText('usage.nav.overview'),
    items: [
      {
        id: USAGE_NAV_ID,
        label: uiText('usage.nav.usage'),
        icon: 'Activity',
      },
      {
        id: SUBSCRIPTIONS_NAV_ID,
        label: uiText('usage.nav.subscriptionsShort'),
        icon: 'Dollar',
        count: activeSubscriptionsCount > 0 ? activeSubscriptionsCount : undefined,
      },
    ],
  };

  if (configuredProjects.length === 0) return [overviewGroup];

  return [
    overviewGroup,
    {
      id: 'projects',
      label: uiText('components.projects.2ae76d'),
      items: configuredProjects.map((project) => ({
        id: project.projectId as string,
        label: project.projectName,
        icon: project.isHome ? 'Chat' : 'FolderOpen',
        count: project.requests > 0 ? project.requests : undefined,
      })),
    },
  ];
}

function resolveViewHeader(isSubscriptionsView: boolean, activeProjectSummary: UsageProjectItem | null) {
  const usageLabel = uiText('usage.nav.usage');
  if (isSubscriptionsView) {
    const subsLabel = uiText('usage.nav.subscriptionsShort');
    return {
      breadcrumbs: [usageLabel, subsLabel],
      title: subsLabel,
      description: uiText('usage.description.subscriptionsMinimal'),
      icon: 'Dollar' as const,
    };
  }
  if (activeProjectSummary) {
    return {
      breadcrumbs: [usageLabel, activeProjectSummary.projectName],
      title: activeProjectSummary.projectName,
      description: uiText('usage.description.project'),
      icon: 'Activity' as const,
    };
  }
  return {
    breadcrumbs: [usageLabel],
    title: usageLabel,
    description: uiText('usage.description.usageMinimal'),
    icon: 'Activity' as const,
  };
}

function filterProjectsForScope(projects: readonly UsageProjectItem[], scope: UsageScopeSelection): UsageProjectItem[] {
  if (scope === 'lilka') return projects.filter((project) => project.projectKind === 'lilka');
  if (scope === 'other') return projects.filter((project) => project.projectKind !== 'lilka');
  return [...projects];
}

function UsageMainContent({ isSubscriptionsView, state }: { isSubscriptionsView: boolean; state: UsageDashboardState }) {
  const data = state.dashboardQuery.data;

  if (isSubscriptionsView) {
    return (
      <SubscriptionsManagerView
        liveQuotas={data?.quotas.liveQuotas ?? []}
        configuredQuotas={data?.quotas.configuredQuotas ?? []}
        savingsBySubscription={data?.savings.bySubscription ?? []}
        onCreateNew={state.openCreateSubscription}
        onEdit={state.openEditSubscription}
        onOpenAliases={() => state.openAliasesDialog(null)}
        onChanged={state.invalidateUsage}
      />
    );
  }

  const hasSelectedProject = Boolean(state.selectedProjectId);
  const topBar = (
    <UsageTopBar
      scope={state.scopeSelection}
      hasSelectedProject={hasSelectedProject}
      onSelectScope={state.selectScope}
      range={state.range}
      onSelectRange={state.setRange}
      isSyncPending={state.syncMutation.isPending}
      retryingSource={state.retryingSource}
      latestSyncMs={state.latestSyncMs}
      warnings={state.activeSyncWarnings}
      onSyncNow={state.syncNow}
      onRetrySource={state.retrySyncSource}
      onDismissWarning={state.dismissSyncWarning}
      onDismissAllWarnings={state.dismissAllSyncWarnings}
    />
  );

  if (state.dashboardQuery.isLoading) {
    return (
      <Stack gap={16}>
        {topBar}
        <InlineStatus compact>{uiText('console.loading.recorded.usage.cb8e33')}</InlineStatus>
      </Stack>
    );
  }

  if (state.dashboardQuery.isError) {
    return (
      <Stack gap={16}>
        {topBar}
        <InlineStatus tone="error">
          {uiText('console.could.not.load.usage.652e8c')}{' '}
          <button type="button" onClick={() => void state.dashboardQuery.refetch()}>
            {uiText('harness.implementation.ui.01')}
          </button>
          <details>
            <summary>{uiText('harness.implementation.ui.23')}</summary>
            <pre className={styles.errorDetail}>{state.dashboardQuery.error?.message}</pre>
          </details>
        </InlineStatus>
      </Stack>
    );
  }

  const isEmpty = !data || data.totals.requests === 0;
  const syncLabel = state.syncMutation.isPending ? uiText('usage.actions.syncing') : uiText('usage.actions.syncShort');
  const visibleProjects = !hasSelectedProject && data ? filterProjectsForScope(data.projects, state.scopeSelection) : [];

  return (
    <Stack gap={16}>
      {topBar}

      {hasSelectedProject ? (
        <div>
          <Button size="sm" variant="ghost" onClick={() => state.selectProject(undefined)}>
            {uiText('usage.backToAllProjects')}
          </Button>
        </div>
      ) : null}

      {data ? <UsageKpiCards totals={data.totals} savings={data.savings} /> : null}

      {isEmpty ? (
        <>
          <EmptyState
            icon="Activity"
            title={state.hasActiveFilters ? uiText('usage.noRecordsForFilterTitle') : uiText('console.no.recorded.usage.1d1560')}
            description={state.hasActiveFilters ? uiText('usage.noRecordsForScopeDescription') : uiText('usage.emptyDescription')}
            density="inline"
            actions={state.hasActiveFilters ? undefined : [{ label: syncLabel, variant: 'primary', onClick: state.syncNow }]}
          />
          {visibleProjects.length > 0 ? <UsageProjectsTable projects={visibleProjects} onSelectProject={state.selectProject} /> : null}
        </>
      ) : (
        <>
          <UsageTrendChart series={data.series} metric={state.chartMetric} onMetricChange={state.setChartMetric} />

          {visibleProjects.length > 0 ? <UsageProjectsTable projects={visibleProjects} onSelectProject={state.selectProject} /> : null}

          <UsageProvidersTable
            providers={data.providers}
            availableProviders={data.availableProviders}
            providerFilter={state.providerFilter}
            onProviderFilterChange={state.setProviderFilter}
            origin={state.origin}
            onOriginChange={state.setOrigin}
          />
        </>
      )}
    </Stack>
  );
}

/**
 * Top-level Usage surface focused on spend, API-equivalent value, tokens,
 * per-project and provider breakdown, actionable sync warnings, and subscription quota control.
 */
export function UsageView({ selectedProject, onSelectProject }: { selectedProject?: string; onSelectProject?: (next: string | undefined) => void }) {
  const state = useUsageDashboardState({ selectedProject, onSelectProject });
  const isSubscriptionsView = state.activeNavId === SUBSCRIPTIONS_NAV_ID;
  const projects = state.dashboardQuery.data?.projects ?? [];
  const configuredProjects = useMemo(() => projects.filter((project) => project.projectKind === 'lilka' && Boolean(project.projectId)), [projects]);
  const activeProjectSummary = useMemo(
    () => (state.selectedProjectId ? (projects.find((project) => project.projectId === state.selectedProjectId) ?? null) : null),
    [projects, state.selectedProjectId],
  );
  const navGroups = useMemo(() => buildNavGroups(configuredProjects, state.activeSubscriptionsCount), [configuredProjects, state.activeSubscriptionsCount]);
  const activeContextNavId = isSubscriptionsView ? SUBSCRIPTIONS_NAV_ID : (state.selectedProjectId ?? USAGE_NAV_ID);
  const header = resolveViewHeader(isSubscriptionsView, activeProjectSummary);

  return (
    <div className={styles.rootRow}>
      <ContextNav groups={navGroups} activeId={activeContextNavId} onSelect={state.selectNav} ariaLabel={uiText('usage.nav.aria')} variant="explorer" />
      <ContentShell breadcrumbs={header.breadcrumbs} title={header.title} description={header.description} icon={header.icon}>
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
