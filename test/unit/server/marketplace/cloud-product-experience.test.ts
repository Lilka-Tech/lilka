import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { WebhookEndpointService } from '@server/api/cloud/domain/services/webhook-endpoint.service';
import { TypeOrmCloudControlPlaneService } from '@server/api/cloud/domain/typeorm-cloud-control-plane.service';
import { t } from '@/client/lilka/i18n';

describe('cloud product experience contracts', () => {
  it('shows billing, deployment test/rollback, webhook preview/history and run detail actions', () => {
    const source = readFileSync('src/client/lilka/features/cloud/CloudPage.tsx', 'utf8');
    for (const contract of [
      '/v1/billing/summary',
      '/rollback',
      '/test',
      '/deliveries',
      '/details',
      'estimatedCostCents',
      "runAction(row.id, 'cancel')",
      "runAction(row.id, 'retry')",
    ])
      expect(source).toContain(contract);
    expect(source).toContain('Webhook · Pro');
    expect(source).toContain("capabilities?.includes('webhooks')");
    expect(source).toContain("revision.targetKind === 'agency'");
    for (const [key, text] of [
      ['components.cancel.c111e0', 'Cancel'],
      ['components.repeat.453660', 'Repeat'],
      ['cloud.copy.the.url.and.secret.now.the.secret.will.187d8f', 'Copy the URL and secret now. The secret will not be shown again:'],
    ]) {
      expect(source).toContain(`uiText('${key}')`);
      expect(t(key)).toBe(text);
    }
    const triggers = readFileSync('src/client/lilka/features/console/views/TriggersView.tsx', 'utf8');
    expect(triggers).toContain("uiText('components.configure.pro.webhook.trigger.0d005e')");
    expect(t('components.configure.pro.webhook.trigger.0d005e')).toBe('Configure Pro webhook trigger');
    expect(triggers).toContain("navigate('/cloud?section=endpoints')");
  });
  it('keeps every cloud request on the selected tenant and clears it on logout', () => {
    const cloud = readFileSync('src/client/lilka/features/cloud/CloudPage.tsx', 'utf8');
    const auth = readFileSync('src/client/lilka/contexts/AuthContext.tsx', 'utf8');
    expect(cloud).toContain("'x-lilka-tenant-id': tenantId");
    expect(cloud).toContain('localStorage.setItem(ACTIVE_TENANT_KEY, tenantId)');
    expect(auth).toContain("localStorage.removeItem('lilka:active-tenant-id')");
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
