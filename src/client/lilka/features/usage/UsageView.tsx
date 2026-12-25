import { useMemo } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { ModelAliasesDialog } from './components/ModelAliasesDialog';
import { SubscriptionEditorDialog } from './components/SubscriptionEditorDialog';
import { SubscriptionsManagerView } from './components/SubscriptionsManagerView';
import { UsageKpiCards } from './components/UsageKpiCards';
import { UsageProvidersTable } from './components/UsageProvidersTable';
import { UsageTopBar } from './components/UsageTopBar';
import { UsageTrendChart } from './components/UsageTrendChart';
import { SUBSCRIPTIONS_NAV_ID, USAGE_NAV_ID, useUsageDashboardState } from './hooks/useUsageDashboardState';
import styles from './UsageView.module.css';

type UsageDashboardState = ReturnType<typeof useUsageDashboardState>;

function buildNavItems(activeSubscriptionsCount: number): ContextNavItem[] {
  return [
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
  ];
}

function resolveViewHeader(isSubscriptionsView: boolean) {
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
  return {
    breadcrumbs: [usageLabel],
    title: usageLabel,
    description: uiText('usage.description.usageMinimal'),
    icon: 'Activity' as const,
  };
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

  const topBar = (
    <UsageTopBar
      scope={state.scopeSelection}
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

  return (
    <Stack gap={16}>
      {topBar}

      {data ? <UsageKpiCards totals={data.totals} savings={data.savings} /> : null}

      {isEmpty ? (
        <EmptyState
          icon="Activity"
          title={state.hasActiveFilters ? uiText('usage.noRecordsForFilterTitle') : uiText('console.no.recorded.usage.1d1560')}
          description={state.hasActiveFilters ? uiText('usage.noRecordsForScopeDescription') : uiText('usage.emptyDescription')}
          density="inline"
          actions={state.hasActiveFilters ? undefined : [{ label: syncLabel, variant: 'primary', onClick: state.syncNow }]}
        />
      ) : (
        <>
          <UsageTrendChart series={data.series} metric={state.chartMetric} onMetricChange={state.setChartMetric} />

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
 * provider breakdown, actionable sync warnings, and subscription quota control.
 */
export function UsageView({ selectedProject, onSelectProject }: { selectedProject?: string; onSelectProject?: (next: string | undefined) => void }) {
  const state = useUsageDashboardState({ selectedProject, onSelectProject });
  const isSubscriptionsView = state.activeNavId === SUBSCRIPTIONS_NAV_ID;
  const navItems = useMemo(() => buildNavItems(state.activeSubscriptionsCount), [state.activeSubscriptionsCount]);
  const header = resolveViewHeader(isSubscriptionsView);

  return (
    <div className={styles.rootRow}>
      <ContextNav items={navItems} activeId={state.activeNavId} onSelect={state.selectNav} ariaLabel={uiText('usage.nav.aria')} variant="explorer" />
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
