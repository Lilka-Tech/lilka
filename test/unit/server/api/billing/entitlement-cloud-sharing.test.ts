import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';

// Spec anchor: CLOUD-02 (IF o usuário não está em plano Pro THEN the system SHALL negar a
// publicação e informar que o recurso exige Pro). Gating is done via a new `cloud_sharing`
// capability on EntitlementPolicy (AD-013).

const LIMITS = { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 };

function policyWith(capabilities: string[], active = true) {
  const billing = {
    currentPlan: mock(async () => ({ code: capabilities.includes('cloud_sharing') ? 'enterprise' : 'free', capabilities, limits: LIMITS })),
  } as any;
  const tenants = { isActive: mock(async () => active) } as any;
  return new EntitlementPolicy(billing, tenants);
}

describe('EntitlementPolicy cloud_sharing gating', () => {
  it('throws when the tenant plan does not grant cloud_sharing (CLOUD-02 non-Pro denied)', async () => {
    const policy = policyWith(['cloud_runs', 'webhooks']);

    await expect(policy.require('tenant-free', 'cloud_sharing')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.require('tenant-free', 'cloud_sharing')).rejects.toThrow('cloud_sharing capability requires an active paid plan');
  });

  it('resolves the entitlement when the plan grants cloud_sharing (CLOUD-02 Pro path allowed)', async () => {
    const policy = policyWith(['cloud_runs', 'webhooks', 'cloud_sharing']);

    const entitlement = await policy.require('tenant-pro', 'cloud_sharing');

    expect(entitlement.capabilities).toContain('cloud_sharing');
  });
});
