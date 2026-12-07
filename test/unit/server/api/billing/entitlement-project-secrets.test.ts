import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';

// Spec anchors: SEC-10 (WHERE o projeto não está no plano Pro the system SHALL tornar os secrets
// read-only) and SEC-01 (armazenar valor no vault quando Pro). Gating is done via a new
// `project_secrets` capability on EntitlementPolicy (AD-008).

const LIMITS = { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 };

function policyWith(capabilities: string[], active = true) {
  const billing = {
    currentPlan: mock(async () => ({ code: capabilities.includes('project_secrets') ? 'enterprise' : 'free', capabilities, limits: LIMITS })),
  } as any;
  const tenants = { isActive: mock(async () => active) } as any;
  return new EntitlementPolicy(billing, tenants);
}

describe('EntitlementPolicy project_secrets gating', () => {
  it('throws when the tenant plan does not grant project_secrets (SEC-10 read-only fallback)', async () => {
    const policy = policyWith(['cloud_runs', 'webhooks']);

    await expect(policy.require('tenant-free', 'project_secrets')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.require('tenant-free', 'project_secrets')).rejects.toThrow('project_secrets capability requires an active paid plan');
  });

  it('resolves the entitlement when the plan grants project_secrets (SEC-01 Pro path)', async () => {
    const policy = policyWith(['cloud_runs', 'webhooks', 'project_secrets']);

    const entitlement = await policy.require('tenant-pro', 'project_secrets');

    expect(entitlement.capabilities).toContain('project_secrets');
  });

  it('throws for an inactive tenant even if capabilities would otherwise include it', async () => {
    const policy = policyWith(['project_secrets'], false);

    await expect(policy.require('tenant-suspended', 'project_secrets')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
