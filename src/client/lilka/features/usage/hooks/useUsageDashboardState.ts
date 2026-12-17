import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type {
  UsageBillingCategoryKey,
  UsageDashboardData,
  UsageGranularity,
  UsageOriginFilter,
  UsageProjectItem,
  UsageRangePreset,
  UsageSubscriptionItem,
  UsageSubscriptionSuggestionItem,
} from '../usageFormatters';

export const ALL_PROJECTS_ID = '__all__';
export const UNASSIGNED_ID = '__unassigned__';
export const SUBSCRIPTIONS_NAV_ID = '__subscriptions__';

export interface UseUsageDashboardStateInput {
  selectedProject?: string;
  onSelectProject?: (next: string | undefined) => void;
}

function resolveDashboardScope(activeNavId: string): 'all' | 'unassigned' | 'project' {
  if (activeNavId === ALL_PROJECTS_ID || activeNavId === SUBSCRIPTIONS_NAV_ID) return 'all';
  if (activeNavId === UNASSIGNED_ID) return 'unassigned';
  return 'project';
}

function findActiveProjectSummary(activeNavId: string, projects: readonly UsageProjectItem[]): UsageProjectItem | null {
  if (activeNavId === ALL_PROJECTS_ID || activeNavId === SUBSCRIPTIONS_NAV_ID) return null;
  if (activeNavId === UNASSIGNED_ID) return projects.find((project) => !project.projectId) ?? null;
  return projects.find((project) => project.projectId === activeNavId) ?? null;
}

function shouldAutoSyncUsage(meta: UsageDashboardData['meta'] | undefined): boolean {
  if (!meta) return false;
  if (meta.openRouterCatalog.modelCount !== 0 || meta.syncRuns.length !== 0) return false;
  return meta.externalSyncEnabled || meta.liveQuotasEnabled;
}

function useUsageNavSelection({ selectedProject, onSelectProject }: UseUsageDashboardStateInput) {
  const [internalNavId, setInternalNavId] = useState<string>(ALL_PROJECTS_ID);
  const prevSelectedProjectRef = useRef<string | undefined>(selectedProject);
  const selfClearedForSubscriptionsRef = useRef(false);

  useEffect(() => {
    const prevSelected = prevSelectedProjectRef.current;
    prevSelectedProjectRef.current = selectedProject;

    if (selectedProject !== undefined) {
      selfClearedForSubscriptionsRef.current = false;
      setInternalNavId((current) => (current === ALL_PROJECTS_ID ? current : ALL_PROJECTS_ID));
      return;
    }

    if (prevSelected !== undefined) {
      if (selfClearedForSubscriptionsRef.current) {
        selfClearedForSubscriptionsRef.current = false;
        return;
      }
      setInternalNavId(ALL_PROJECTS_ID);
    }
  }, [selectedProject]);

  const activeNavId = selectedProject ?? internalNavId;

  const selectNav = useCallback(
    (nextId: string) => {
      const clearsProject = nextId === ALL_PROJECTS_ID || nextId === SUBSCRIPTIONS_NAV_ID;
      selfClearedForSubscriptionsRef.current = nextId === SUBSCRIPTIONS_NAV_ID && selectedProject !== undefined;
      setInternalNavId(nextId);
      onSelectProject?.(clearsProject ? undefined : nextId);
    },
    [onSelectProject, selectedProject],
  );

  return { activeNavId, selectNav };
}

function useUsageDialogState(subscriptionsById: ReadonlyMap<string, UsageSubscriptionItem>, selectNav: (nextId: string) => void) {
  const [aliasesDialogOpen, setAliasesDialogOpen] = useState(false);
  const [aliasPrefillPattern, setAliasPrefillPattern] = useState<string | null>(null);

  const [subEditorOpen, setSubEditorOpen] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<UsageSubscriptionItem | null>(null);
  const [initialPresetId, setInitialPresetId] = useState<string | null>(null);
  const [initialSuggestion, setInitialSuggestion] = useState<UsageSubscriptionSuggestionItem | null>(null);

  const openAliasesDialog = useCallback((pattern?: string | null) => {
    setAliasPrefillPattern(pattern ?? null);
    setAliasesDialogOpen(true);
  }, []);

  const closeAliasesDialog = useCallback(() => {
    setAliasesDialogOpen(false);
    setAliasPrefillPattern(null);
  }, []);

  const openCreateSubscription = useCallback((presetId?: string | null, suggestion?: UsageSubscriptionSuggestionItem | null) => {
    setEditingSubscription(null);
    setInitialPresetId(presetId ?? null);
    setInitialSuggestion(suggestion ?? null);
    setSubEditorOpen(true);
  }, []);

  const openEditSubscription = useCallback((subscription: UsageSubscriptionItem) => {
    setEditingSubscription(subscription);
    setInitialPresetId(null);
    setInitialSuggestion(null);
    setSubEditorOpen(true);
  }, []);

  const openEditSubscriptionById = useCallback(
    (subscriptionId: string) => {
      const target = subscriptionsById.get(subscriptionId);
      if (target) {
        openEditSubscription(target);
      } else {
        selectNav(SUBSCRIPTIONS_NAV_ID);
      }
    },
    [subscriptionsById, openEditSubscription, selectNav],
  );

  const closeSubEditor = useCallback(() => {
    setSubEditorOpen(false);
    setEditingSubscription(null);
    setInitialPresetId(null);
    setInitialSuggestion(null);
  }, []);

  return {
    aliasesDialogOpen,
    aliasPrefillPattern,
    openAliasesDialog,
    closeAliasesDialog,
    subEditorOpen,
    editingSubscription,
    initialPresetId,
    initialSuggestion,
    openCreateSubscription,
    openEditSubscription,
    openEditSubscriptionById,
    closeSubEditor,
  };
}

function useInitialUsageSync(meta: UsageDashboardData['meta'] | undefined, syncMutate: (input: { force: boolean }) => void, isPending: boolean) {
  const autoSyncTriggeredRef = useRef(false);

  useEffect(() => {
    if (autoSyncTriggeredRef.current || isPending) return;
    if (!shouldAutoSyncUsage(meta)) return;
    autoSyncTriggeredRef.current = true;
    syncMutate({ force: false });
  }, [meta, syncMutate, isPending]);

  return autoSyncTriggeredRef;
}

function useUsageFilterState(activeNavId: string) {
  const [range, setRange] = useState<UsageRangePreset>('30d');
  const [granularity, setGranularity] = useState<UsageGranularity>('daily');
  const [origin, setOrigin] = useState<UsageOriginFilter>('all');
  const [billingCategory, setBillingCategory] = useState<UsageBillingCategoryKey | null>(null);
  const [providerFilter, setProviderFilter] = useState<string | null>(null);
  const [chartMetric, setChartMetric] = useState<'usd' | 'tokens'>('usd');

  const queryInput = useMemo(() => {
    const scope = resolveDashboardScope(activeNavId);
    return {
      range,
      granularity,
      scope,
      projectId: scope === 'project' ? activeNavId : null,
      origin,
      billingCategory,
      provider: providerFilter,
    };
  }, [activeNavId, range, granularity, origin, billingCategory, providerFilter]);

  const hasActiveFilters = origin !== 'all' || billingCategory !== null || providerFilter !== null;

  return {
    range,
    setRange,
    granularity,
    setGranularity,
    origin,
    setOrigin,
    billingCategory,
    setBillingCategory,
    providerFilter,
    setProviderFilter,
    chartMetric,
    setChartMetric,
    hasActiveFilters,
    queryInput,
  };
}

function useUsageQueriesAndSync(queryInput: ReturnType<typeof useUsageFilterState>['queryInput'], activeNavId: string) {
  const utils = trpc.useUtils();
  const dashboardQuery = trpc.usageRouter.getDashboard.useQuery(queryInput, {
    refetchInterval: 30_000,
  });
  const subscriptionsQuery = trpc.usageRouter.listSubscriptions.useQuery(undefined, {
    refetchInterval: 60_000,
  });

  const invalidateUsage = useCallback(() => {
    void utils.usageRouter.getDashboard.invalidate();
    void utils.usageRouter.listSubscriptions.invalidate();
    void utils.usageRouter.getQuotas.invalidate();
    void utils.usageRouter.listAliases.invalidate();
  }, [utils]);

  const syncMutation = trpc.usageRouter.syncNow.useMutation({
    onSuccess: invalidateUsage,
  });
  const syncMutate = syncMutation.mutate;
  const autoSyncTriggeredRef = useInitialUsageSync(dashboardQuery.data?.meta, syncMutate, syncMutation.isPending);

  const syncNow = useCallback(() => {
    if (syncMutation.isPending) return;
    autoSyncTriggeredRef.current = true;
    syncMutate({ force: true });
  }, [autoSyncTriggeredRef, syncMutate, syncMutation.isPending]);

  const subscriptions = useMemo(() => subscriptionsQuery.data?.subscriptions ?? [], [subscriptionsQuery.data?.subscriptions]);
  const subscriptionsById = useMemo(() => new Map(subscriptions.map((item) => [item.id, item])), [subscriptions]);
  const activeSubscriptionsCount = useMemo(() => subscriptions.filter((item) => item.active).length, [subscriptions]);

  const projects = useMemo(() => dashboardQuery.data?.projects ?? [], [dashboardQuery.data?.projects]);
  const activeProjectSummary = useMemo(() => findActiveProjectSummary(activeNavId, projects), [activeNavId, projects]);

  return {
    dashboardQuery,
    subscriptionsQuery,
    subscriptions,
    subscriptionsById,
    activeSubscriptionsCount,
    activeProjectSummary,
    syncMutation,
    syncNow,
    invalidateUsage,
  };
}

export function useUsageDashboardState({ selectedProject, onSelectProject }: UseUsageDashboardStateInput) {
  const { activeNavId, selectNav } = useUsageNavSelection({ selectedProject, onSelectProject });
  const { queryInput, ...filters } = useUsageFilterState(activeNavId);
  const { subscriptionsById, ...queries } = useUsageQueriesAndSync(queryInput, activeNavId);
  const dialogs = useUsageDialogState(subscriptionsById, selectNav);

  return {
    activeNavId,
    selectNav,
    ...filters,
    ...queries,
    ...dialogs,
  };
}
