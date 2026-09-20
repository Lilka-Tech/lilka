import { useCallback, useMemo } from 'react';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { apiTrpc, apiTrpcClient } from '@/client/lilka/service';

/** Capabilities unlocked by a paid plan. Mirrors the billing entitlement policy. */
export type SubscriptionCapability = 'webhooks' | 'cloud_runs' | 'cloud_agencies' | string;

export interface SubscriptionState {
  /** Whether the entitlement query is still loading. */
  isLoading: boolean;
  /** Whether the entitlement query failed (e.g. offline or signed out). */
  isError: boolean;
  /** Plan identifier reported by the billing service (e.g. `free`, `pro`, `team`). */
  plan: string;
  /** True when the tenant is on any paid plan (anything other than `free`). */
  isPaid: boolean;
  /** Capabilities granted to the current tenant. */
  capabilities: SubscriptionCapability[];
  /** Convenience flags for the features gated behind a paid plan. */
  canUseWebhooks: boolean;
  canRunInCloud: boolean;
  /** Open Stripe checkout to subscribe to a paid plan. */
  subscribe: () => Promise<void>;
  /** Open the Stripe billing portal to manage an existing subscription. */
  manageBilling: () => Promise<void>;
  /** Force a refetch of the entitlement state. */
  refresh: () => void;
}

function hasCapability(capabilities: readonly string[], capability: string): boolean {
  return capabilities.includes(capability);
}

/**
 * Reads the current tenant's billing entitlements and exposes plan gating helpers.
 *
 * Paid features (webhook triggers, cloud-running agencies, etc.) should be gated
 * behind {@link SubscriptionState.isPaid} or the specific capability flags.
 */
export function useSubscription(): SubscriptionState {
  const { isAuthenticated } = useAuth();
  const entitlements = apiTrpc.billing.entitlements.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
    staleTime: 30_000,
  });

  const plan = entitlements.data?.plan ?? 'free';
  const capabilities = useMemo(() => entitlements.data?.capabilities ?? [], [entitlements.data]);
  const isPaid = plan.length > 0 && plan !== 'free';

  const subscribe = useCallback(async () => {
    const returnUrl = `${window.location.origin}${window.location.pathname}`;
    const result = await apiTrpcClient.billing.checkout.mutate({ successUrl: returnUrl, cancelUrl: returnUrl });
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
    plan,
    isPaid,
    capabilities,
    canUseWebhooks: isPaid || hasCapability(capabilities, 'webhooks'),
    canRunInCloud: isPaid || hasCapability(capabilities, 'cloud_runs') || hasCapability(capabilities, 'cloud_agencies'),
    subscribe,
    manageBilling,
    refresh,
  };
}
