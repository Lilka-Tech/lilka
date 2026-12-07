import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { WebhookEndpointService } from '@server/apps/coding-agents/cloud/domain/services/webhook-endpoint.service';
import { TypeOrmCloudControlPlaneService } from '@server/apps/coding-agents/cloud/domain/typeorm-cloud-control-plane.service';
import { t } from '@/client/lilka/i18n';

describe('cloud product experience contracts', () => {
  it('retires the standalone cloud console screen', () => {
    expect(() => readFileSync('src/client/lilka/features/cloud/CloudPage.tsx', 'utf8')).toThrow();
    const appShell = readFileSync('src/client/lilka/layouts/AppShell/AppShell.tsx', 'utf8');
    // The /cloud route now redirects instead of mounting the retired screen.
    expect(appShell).toContain('path="/cloud"');
    expect(appShell).toContain('<Navigate to="/projects" replace />');
    expect(appShell).not.toContain('const CloudPage = lazy');
    const prefetch = readFileSync('src/client/lilka/lib/routePrefetch.ts', 'utf8');
    expect(prefetch).not.toContain('importCloudPage');
  });
  it('removes the webhook trigger entry point from the triggers view', () => {
    const triggers = readFileSync('src/client/lilka/features/console/views/TriggersView.tsx', 'utf8');
    expect(triggers).not.toContain("navigate('/cloud?section=endpoints')");
    expect(triggers).not.toContain("uiText('components.configure.pro.webhook.trigger.0d005e')");
    expect(triggers).not.toContain('Webhook <Chip tone="info">Pro</Chip>');
  });
  it('surfaces subscription plans and paid feature gating in the harness settings section', () => {
    const section = readFileSync('src/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent.tsx', 'utf8');
    expect(section).toContain('useSubscription');
    for (const key of [
      'subscription.plan.organization',
      'subscription.plan.free.a1f233',
      'subscription.subscribe.to.organization',
      'subscription.manage.billing.a1f239',
      'subscription.paid.features.title.a1f241',
    ]) {
      expect(section).toContain(`uiText('${key}')`);
      expect(t(key).length).toBeGreaterThan(0);
      expect(t(key)).not.toBe('Unavailable');
    }
    const harnessTypes = readFileSync('src/client/lilka/features/projects/harness/harness.types.ts', 'utf8');
    expect(harnessTypes).toContain("path: 'settings/subscription'");
    const hook = readFileSync('src/client/lilka/features/billing/useSubscription.ts', 'utf8');
    expect(hook).toContain('apiTrpc.billing.entitlements');
    expect(hook).toContain('billing.checkout.mutate');
    expect(hook).toContain('billing.portal.mutate');
  });
  it('returns tenant-scoped delivery history without raw webhook payloads', async () => {
    const endpoints = { findOneBy: async (where: any) => (where.tenantId === 'tenant-a' ? { id: 'ep-1', tenantId: 'tenant-a', deletedAt: null } : null) };
    const deliveries = {
      find: async () => [
        {
          id: 'delivery-1',
          tenantId: 'tenant-a',
          endpointId: 'ep-1',
          payload: { secret: 'must-not-return' },
          canonicalInput: { title: 'Alert' },
          status: 'dispatched',
        },
      ],
    };
    const service = new WebhookEndpointService(
      endpoints as any,
      deliveries as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const history = await service.history('tenant-a', 'ep-1');
    expect(history).toEqual([{ id: 'delivery-1', tenantId: 'tenant-a', endpointId: 'ep-1', canonicalInput: { title: 'Alert' }, status: 'dispatched' }]);
    await expect(service.history('tenant-b', 'ep-1')).rejects.toThrow();
  });
  it('checks the paid webhook entitlement before accepting an ingress delivery', async () => {
    let deliveryLookup = false;
    const endpoints = {
      findOneBy: async () => ({
        id: 'ep-1',
        tenantId: 'tenant-free',
        status: 'active',
        deletedAt: null,
        projectId: '00000000-0000-4000-8000-000000000001',
        agencyId: '00000000-0000-4000-8000-000000000002',
        secretHash: 'hash',
        provider: 'generic',
        mapping: {},
      }),
    };
    const deliveries = {
      findOneBy: async () => {
        deliveryLookup = true;
        return null;
      },
    };
    const limits = { assertCanUseWebhook: async () => Promise.reject(new Error('paid plan required')) };
    const security = { matchesSecret: () => true };
    const projectAuth = { assertProjectInTenant: async () => {} };
    const service = new WebhookEndpointService(
      endpoints as any,
      deliveries as any,
      security as any,
      {} as any,
      {} as any,
      limits as any,
      {} as any,
      {} as any,
      projectAuth as any,
    );

    await expect(service.ingest('public-id', 'secret', { event: 'created' })).rejects.toThrow('paid plan required');
    expect(deliveryLookup).toBe(false);
  });
  it('aggregates attempts into run usage and estimated cost details', async () => {
    const run = { id: 'run-1', tenantId: 'tenant-a' };
    const service = new TypeOrmCloudControlPlaneService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOneBy: async () => run } as any,
      {
        find: async () => [
          { number: 1, usage: { input_tokens: 10, costCents: 2 } },
          { number: 2, usage: { input_tokens: 4, costCents: 3 } },
        ],
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    service.listEvents = async () => [{ sequence: 1 }] as any;
    service.listArtifacts = async () => [{ name: 'result.json' }] as any;
    const details = await service.getRunDetails('tenant-a', 'run-1');
    expect(details.usage).toEqual({ input_tokens: 14, costCents: 5 });
    expect(details.estimatedCostCents).toBe(5);
    expect(details.events).toHaveLength(1);
    expect(details.artifacts).toHaveLength(1);
  });
});
