import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type { UsageDashboardData, UsageOriginFilter, UsageRangePreset, UsageSubscriptionItem, UsageSubscriptionSuggestionItem } from '../usageFormatters';

export const USAGE_NAV_ID = '__usage__';
export const SUBSCRIPTIONS_NAV_ID = '__subscriptions__';

export type UsageScopeSelection = 'global' | 'lilka' | 'other';
export type UsageSyncWarningItem = UsageDashboardData['meta']['syncRuns'][number];

const DISMISSED_WARNINGS_STORAGE_KEY = 'lilka.usage.dismissedSyncWarnings';
const STALE_ERROR_RETRY_MS = 5 * 60 * 1000;
const STALE_SYNC_REFRESH_MS = 30 * 60 * 1000;

export interface UseUsageDashboardStateInput {
  selectedProject?: string;
  onSelectProject?: (next: string | undefined) => void;
}

function warningSignature(source: string, lastSyncAtMs: number): string {
  return `${source}:${lastSyncAtMs}`;
}

function readDismissedWarnings(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DISMISSED_WARNINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writeDismissedWarnings(keys: readonly string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DISMISSED_WARNINGS_STORAGE_KEY, JSON.stringify(keys.slice(-100)));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function isActiveSubscriptionPlan(sub: UsageSubscriptionItem, liveLinkedIds?: ReadonlySet<string>): boolean {
  if (!sub.active) return false;
  if (sub.planTier === 'subscription' || sub.planTier === 'enterprise') return true;
  if (sub.quotaLimitType !== 'none' && sub.quotaLimitValue != null && sub.quotaLimitValue > 0) return true;
  return Boolean(liveLinkedIds?.has(sub.id));
}

function shouldAutoSyncUsage(meta: UsageDashboardData['meta'] | undefined, nowMs = Date.now()): boolean {
  if (!meta) return false;
  if (!meta.externalSyncEnabled && !meta.liveQuotasEnabled) return false;
  if (meta.openRouterCatalog.modelCount === 0 && meta.syncRuns.length === 0) return true;
  if (meta.syncRuns.length === 0) return false;

  const hasStaleError = meta.syncRuns.some((run) => run.status === 'error' && nowMs - run.lastSyncAtMs > STALE_ERROR_RETRY_MS);
  if (hasStaleError) return true;

  const latestSyncMs = meta.syncRuns.reduce((latest, run) => Math.max(latest, run.lastSyncAtMs), 0);
  return latestSyncMs > 0 && nowMs - latestSyncMs > STALE_SYNC_REFRESH_MS;
}

function useUsageNavSelection({ selectedProject, onSelectProject }: UseUsageDashboardStateInput) {
  const [activeNavId, setActiveNavId] = useState<string>(USAGE_NAV_ID);
  const [internalSelectedProject, setInternalSelectedProject] = useState<string | undefined>(selectedProject);
  const isControlled = typeof onSelectProject === 'function';
  const effectiveSelectedProject = isControlled ? selectedProject : internalSelectedProject;

  useEffect(() => {
    if (!isControlled) {
      setInternalSelectedProject(selectedProject);
    }
  }, [isControlled, selectedProject]);

  const prevSelectedProjectRef = useRef<string | undefined>(effectiveSelectedProject);
  const selfClearedForSubscriptionsRef = useRef(false);

  useEffect(() => {
    const prevSelected = prevSelectedProjectRef.current;
    prevSelectedProjectRef.current = effectiveSelectedProject;

    if (effectiveSelectedProject !== undefined) {
      selfClearedForSubscriptionsRef.current = false;
      setActiveNavId(USAGE_NAV_ID);
      return;
    }

    if (prevSelected !== undefined) {
      if (selfClearedForSubscriptionsRef.current) {
        selfClearedForSubscriptionsRef.current = false;
        return;
      }
      setActiveNavId(USAGE_NAV_ID);
    }
  }, [effectiveSelectedProject]);

  const selectProject = useCallback(
    (nextProjectId: string | undefined) => {
      selfClearedForSubscriptionsRef.current = false;
      setActiveNavId(USAGE_NAV_ID);
      if (isControlled) {
        onSelectProject(nextProjectId);
      } else {
        setInternalSelectedProject(nextProjectId);
      }
    },
    [isControlled, onSelectProject],
  );

  const selectNav = useCallback(
    (nextId: string) => {
      if (nextId === SUBSCRIPTIONS_NAV_ID) {
        selfClearedForSubscriptionsRef.current = effectiveSelectedProject !== undefined;
        setActiveNavId(SUBSCRIPTIONS_NAV_ID);
        if (effectiveSelectedProject !== undefined) {
          if (isControlled) onSelectProject(undefined);
          else setInternalSelectedProject(undefined);
        }
        return;
      }

      if (nextId === USAGE_NAV_ID) {
        selectProject(undefined);
        return;
      }

      selectProject(nextId);
    },
    [effectiveSelectedProject, isControlled, onSelectProject, selectProject],
  );

  return { activeNavId, selectedProjectId: effectiveSelectedProject, selectProject, selectNav };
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

function useUsageFilterState(selectedProject: string | undefined, onSelectProject?: (next: string | undefined) => void) {
  const [scopeSelection, setScopeSelection] = useState<UsageScopeSelection>('global');
  const [range, setRange] = useState<UsageRangePreset>('30d');
  const [origin, setOrigin] = useState<UsageOriginFilter>('all');
  const [providerFilter, setProviderFilter] = useState<string | null>(null);
  const [chartMetric, setChartMetric] = useState<'usd' | 'tokens'>('usd');

  const selectScope = useCallback(
    (next: UsageScopeSelection) => {
      setScopeSelection(next);
      if (selectedProject !== undefined) {
        onSelectProject?.(undefined);
      }
    },
    [onSelectProject, selectedProject],
  );

  const queryInput = useMemo(() => {
    if (selectedProject) {
      return {
        range,
        granularity: 'daily' as const,
        scope: 'project' as const,
        projectId: selectedProject,
        origin,
        billingCategory: null,
        provider: providerFilter,
      };
    }

    const backendScope = scopeSelection === 'global' ? ('all' as const) : scopeSelection;
    return {
      range,
      granularity: 'daily' as const,
      scope: backendScope,
      projectId: null,
      origin,
      billingCategory: null,
      provider: providerFilter,
    };
  }, [selectedProject, scopeSelection, range, origin, providerFilter]);

  const hasActiveFilters = scopeSelection !== 'global' || Boolean(selectedProject) || origin !== 'all' || providerFilter !== null;

  return {
    scopeSelection,
    selectScope,
    range,
    setRange,
    origin,
    setOrigin,
    providerFilter,
    setProviderFilter,
    chartMetric,
    setChartMetric,
    hasActiveFilters,
    queryInput,
  };
}

function useSyncWarningsState(syncRuns: readonly UsageSyncWarningItem[]) {
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(readDismissedWarnings);

  const dismissedSet = useMemo(() => new Set(dismissedKeys), [dismissedKeys]);

  const activeSyncWarnings = useMemo(
    () => syncRuns.filter((run) => run.status === 'error' && !dismissedSet.has(warningSignature(run.source, run.lastSyncAtMs))),
    [syncRuns, dismissedSet],
  );

  const dismissSyncWarning = useCallback((source: string, lastSyncAtMs: number) => {
    const sig = warningSignature(source, lastSyncAtMs);
    setDismissedKeys((prev) => {
      if (prev.includes(sig)) return prev;
      const next = [...prev, sig];
      writeDismissedWarnings(next);
      return next;
    });
  }, []);

  const dismissAllSyncWarnings = useCallback(() => {
    if (activeSyncWarnings.length === 0) return;
    setDismissedKeys((prev) => {
      const nextSet = new Set(prev);
      for (const run of activeSyncWarnings) {
        nextSet.add(warningSignature(run.source, run.lastSyncAtMs));
      }
      const next = [...nextSet];
      writeDismissedWarnings(next);
      return next;
    });
  }, [activeSyncWarnings]);

  const clearDismissedForSource = useCallback((source: string) => {
    const prefix = `${source}:`;
    setDismissedKeys((prev) => {
      const next = prev.filter((key) => !key.startsWith(prefix));
      if (next.length === prev.length) return prev;
      writeDismissedWarnings(next);
      return next;
    });
  }, []);

  return {
    activeSyncWarnings,
    dismissSyncWarning,
    dismissAllSyncWarnings,
    clearDismissedForSource,
  };
}

function useUsageQueriesAndSync(queryInput: ReturnType<typeof useUsageFilterState>['queryInput']) {
  const utils = trpc.useUtils();
  const dashboardQuery = trpc.usageRouter.getDashboard.useQuery(queryInput, {
    refetchInterval: 30_000,
    placeholderData: (previousData) => previousData,
    retry: 2,
  });
  const subscriptionsQuery = trpc.usageRouter.listSubscriptions.useQuery(undefined, {
    refetchInterval: 60_000,
    retry: 2,
  });

  const [retryingSource, setRetryingSource] = useState<string | null>(null);

  const invalidateUsage = useCallback(() => {
    void utils.usageRouter.getDashboard.invalidate();
    void utils.usageRouter.listSubscriptions.invalidate();
    void utils.usageRouter.getQuotas.invalidate();
    void utils.usageRouter.listAliases.invalidate();
  }, [utils]);

  const syncMutation = trpc.usageRouter.syncNow.useMutation({
    onSuccess: invalidateUsage,
    onSettled: () => setRetryingSource(null),
  });
  const syncMutate = syncMutation.mutate;
  const autoSyncTriggeredRef = useInitialUsageSync(dashboardQuery.data?.meta, syncMutate, syncMutation.isPending);

  const syncRuns = useMemo(() => dashboardQuery.data?.meta.syncRuns ?? [], [dashboardQuery.data?.meta.syncRuns]);
  const warningsState = useSyncWarningsState(syncRuns);

  const syncNow = useCallback(() => {
    if (syncMutation.isPending) return;
    autoSyncTriggeredRef.current = true;
    setRetryingSource(null);
    syncMutate({ force: true });
  }, [autoSyncTriggeredRef, syncMutate, syncMutation.isPending]);

  const retrySyncSource = useCallback(
    (source: string) => {
      if (syncMutation.isPending) return;
      autoSyncTriggeredRef.current = true;
      warningsState.clearDismissedForSource(source);
      setRetryingSource(source);
      syncMutate({ force: true, source });
    },
    [autoSyncTriggeredRef, syncMutate, syncMutation.isPending, warningsState],
  );

  const subscriptions = useMemo(() => subscriptionsQuery.data?.subscriptions ?? [], [subscriptionsQuery.data?.subscriptions]);
  const subscriptionsById = useMemo(() => new Map(subscriptions.map((item) => [item.id, item])), [subscriptions]);

  const activeSubscriptionsCount = useMemo(() => {
    const liveQuotas = dashboardQuery.data?.quotas.liveQuotas ?? [];
    const liveLinkedIds = new Set(liveQuotas.map((q) => q.subscriptionId).filter((id): id is string => Boolean(id)));
    const configuredActiveCount = subscriptions.filter((item) => isActiveSubscriptionPlan(item, liveLinkedIds)).length;
    const unlinkedLiveCount = liveQuotas.filter((q) => !q.subscriptionId).length;
    return configuredActiveCount + unlinkedLiveCount;
  }, [subscriptions, dashboardQuery.data?.quotas.liveQuotas]);

  const latestSyncMs = useMemo(
    () =>
      syncRuns.reduce<number | null>((latest, run) => {
        if (latest == null || run.lastSyncAtMs > latest) return run.lastSyncAtMs;
        return latest;
      }, null),
    [syncRuns],
  );

  return {
    dashboardQuery,
    subscriptionsQuery,
    subscriptions,
    subscriptionsById,
    activeSubscriptionsCount,
    syncMutation,
    retryingSource,
    syncNow,
    retrySyncSource,
    latestSyncMs,
    ...warningsState,
    invalidateUsage,
  };
}

export function useUsageDashboardState({ selectedProject, onSelectProject }: UseUsageDashboardStateInput) {
  const { activeNavId, selectedProjectId, selectProject, selectNav } = useUsageNavSelection({ selectedProject, onSelectProject });
  const { queryInput, ...filters } = useUsageFilterState(selectedProjectId, selectProject);
  const { subscriptionsById, ...queries } = useUsageQueriesAndSync(queryInput);
  const dialogs = useUsageDialogState(subscriptionsById, selectNav);

  return {
    activeNavId,
    selectedProjectId,
    selectProject,
    selectNav,
    ...filters,
    ...queries,
    ...dialogs,
  };
}
