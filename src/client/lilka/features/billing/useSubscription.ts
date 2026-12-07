import { hashKey } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { apiTrpc, apiTrpcClient } from '@/client/lilka/service';
import { planCapabilities } from '@/shared/billing/plan-capabilities';

/** Capabilities unlocked by a paid plan. Mirrors the billing entitlement policy. */
export type SubscriptionCapability = 'webhooks' | 'cloud_runs' | 'project_secrets' | 'cloud_sharing' | string;

export interface SubscriptionState {
  /** Whether the entitlement query is still loading. */
  isLoading: boolean;
  /** Whether the entitlement query failed (e.g. offline or signed out). */
  isError: boolean;
  errorMessage: string | null;
  /** Plan identifier reported by the billing service (`free`, `team` or `enterprise`). */
  plan: string;
  /** Presentation only: true for the known Plus and Pro plans. Never use to grant a feature. */
  isPaid: boolean;
  /** Capabilities granted to the current tenant. */
  capabilities: SubscriptionCapability[];
  /** Convenience flags for the features gated behind a paid plan. */
  canUseWebhooks: boolean;
  canRunInCloud: boolean;
  canManageSecrets: boolean;
  canShareSecrets: boolean;
  /** Open Stripe checkout to subscribe to a paid plan. */
  subscribe: () => Promise<void>;
  /** Open the Stripe billing portal to manage an existing subscription. */
  manageBilling: () => Promise<void>;
  /** Force a refetch of the entitlement state. */
  refresh: () => void;
}

/**
 * Reads the current tenant's billing entitlements and exposes plan gating helpers.
 *
 * Gate each feature with its capability flag. isPaid describes the plan only.
 * Canonical plan benefits intersect server-effective entitlements; unknown/offline states grant nothing.
 */
export function useSubscription(): SubscriptionState {
  const { isAuthenticated, user, remoteTenantId } = useAuth();
  const principal = user && 'sub' in user ? user.sub : (user?.email ?? 'signed-out');
  const entitlements = apiTrpc.billing.entitlements.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30_000,
    gcTime: 0,
    queryKeyHashFn: (key) => hashKey(['billing-entitlements', principal, remoteTenantId ?? 'default', key]),
  });

  const plan = isAuthenticated && !entitlements.isLoading && !entitlements.isError ? (entitlements.data?.plan ?? 'free') : 'free';
  const capabilities = useMemo(
    () => planCapabilities(plan).filter((capability) => entitlements.data?.capabilities?.includes(capability)),
    [plan, entitlements.data],
  );
  const isPaid = plan === 'team' || plan === 'enterprise' || plan === 'plus' || plan === 'pro';

  const subscribe = useCallback(async () => {
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const result = await apiTrpcClient.billing.checkout.mutate({
      successUrl: returnUrl,
      cancelUrl: returnUrl,
    });
    window.location.assign(result.url);
  }, []);

  const manageBilling = useCallback(async () => {
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const result = await apiTrpcClient.billing.portal.mutate({ returnUrl });
    window.location.assign(result.url);
  }, []);

  const refresh = useCallback(() => {
    void entitlements.refetch();
  }, [entitlements]);

  return {
    isLoading: entitlements.isLoading,
    isError: entitlements.isError,
    errorMessage: !entitlements.error
      ? null
      : entitlements.error.data?.code === 'UNAUTHORIZED'
        ? uiText('harness.implementation.ui.20')
        : entitlements.error.message?.includes('fetch') || entitlements.error.message?.includes('network')
          ? uiText('harness.implementation.ui.21')
          : uiText('harness.implementation.ui.22'),
    plan,
    isPaid,
    capabilities,
    canUseWebhooks: capabilities.includes('webhooks'),
    canRunInCloud: capabilities.includes('cloud_runs'),
    canManageSecrets: capabilities.includes('project_secrets'),
    canShareSecrets: capabilities.includes('cloud_sharing'),
    subscribe,
    manageBilling,
    refresh,
  };
}
