import { afterEach, describe, expect, it, mock } from 'bun:test';
import { CallbackService } from '@/server/apps/coding-agents/cloud/domain/services/callback.service';
import { CloudKillSwitchService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-kill-switch.service';
import { CloudOperationsService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-operations.service';
import { WebhookSecurityService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-security.service';
import { CloudControlPlaneController } from '@/server/apps/coding-agents/cloud/inbound/cloud-control-plane.controller';
import { WebhookManagementController } from '@/server/apps/coding-agents/cloud/inbound/webhook-management.controller';

describe('cloud callbacks', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('signs the exact callback body after enforcing egress', async () => {
    const asserted: string[] = [];
    const egress = {
      assertAllowed: async (url: string, domains: string[]) => {
        asserted.push(...domains);
        return new URL(url);
      },
    };
    let request: RequestInit | undefined;
    globalThis.fetch = mock(async (_url: string | URL | Request, init?: RequestInit) => {
      request = init;
      return new Response('', { status: 204 });
    }) as typeof fetch;
    const service = new CallbackService(egress as never, new WebhookSecurityService());
    const response = await service.deliver('https://hooks.example.com/result', ['example.com'], 'secret', {
      version: 1,
      runId: 'run-1',
      deliveryId: 'callback-1',
      status: 'completed',
      correlationId: 'correlation-1',
      result: { ok: true },
    });
    expect(response.status).toBe(204);
    expect(asserted).toEqual(['example.com']);
    expect((request?.headers as Record<string, string>)['x-lilka-signature']).toStartWith('v1=');
    expect(request?.redirect).toBe('error');
  });
});

describe('cloud operations', () => {
  it('replays a callback DLQ without creating a new run', async () => {
    const queries: string[] = [];
    const item = { id: 'dlq-1', tenantId: 'tenant-1', sourceId: 'callback-1', stage: 'callback', status: 'pending', replayCount: 0 };
    const repository = {
      findOneBy: async (where: { id: string; tenantId: string }) => (where.tenantId === 'tenant-1' ? item : null),
      findOneByOrFail: async () => ({ ...item, status: 'replayed', replayCount: 1 }),
    };
    const dataSource = {
      transaction: async (work: (manager: { query: (sql: string) => Promise<unknown[]> }) => Promise<void>) =>
        work({
          query: async (sql: string) => {
            queries.push(sql);
            return [];
          },
        }),
    };
    const service = new CloudOperationsService(dataSource as never, repository as never);
    const replayed = await service.replayDeadLetter('tenant-1', 'dlq-1');
    expect(replayed.status).toBe('replayed');
    expect(queries.some((sql) => sql.includes("cloud_callback_delivery SET status = 'pending'"))).toBe(true);
    expect(queries.some((sql) => sql.includes('INSERT INTO cloud_run'))).toBe(false);
  });

  it('fails execution closed when an active tenant kill switch exists', async () => {
    const switches = { findOne: async () => ({ scopeType: 'tenant', expiresAt: null }) };
    const service = new CloudKillSwitchService({} as never, switches as never, {} as never);
    await expect(service.assertExecutionAllowed({ tenantId: 'tenant-1', deploymentId: 'dep-1', artifactDigest: 'sha256:x' })).rejects.toThrow(
      'Cloud execution disabled by tenant kill switch',
    );
  });
});

describe('webhook management & control plane security', () => {
  it('never accepts actor/tenant overrides from a webhook payload and strips stored credential hashes', async () => {
    const endpoint = { id: 'endpoint', projectId: 'project', secretHash: 'HASH', previousSecretHash: 'OLD_HASH' };
    const created = mock(async (_input: unknown) => ({ endpoint, secret: 'ONE_TIME' }));
    const controller = new WebhookManagementController(
      { create: created, list: async () => [endpoint] } as any,
      { require: async () => ({ tenantId: 'trusted-tenant', userId: 'trusted-user' }) } as any,
    );
    const response = await controller.create('Bearer session', 'trusted-tenant', {
      deploymentRevisionId: 'revision',
      projectId: 'project',
      tenantId: 'forged',
      userId: 'forged',
    } as any);
    expect(created.mock.calls[0][0]).toMatchObject({ tenantId: 'trusted-tenant', userId: 'trusted-user' });
    expect(response).toEqual({ endpoint: { id: 'endpoint', projectId: 'project' }, secret: 'ONE_TIME' });
    expect(await controller.list()).toEqual([{ id: 'endpoint', projectId: 'project' }]);
  });

  it('checks project role before updating a webhook endpoint', async () => {
    const update = mock(async () => ({}));
    const authorizeEndpoint = mock(async () => {
      throw new Error('Project permission denied');
    });
    const controller = new WebhookManagementController(
      { update, authorizeEndpoint } as any,
      { require: async () => ({ tenantId: 'tenant', userId: 'viewer' }) } as any,
    );
    await expect(controller.update('Bearer session', 'tenant', 'endpoint', {})).rejects.toThrow('Project permission denied');
    expect(update).not.toHaveBeenCalled();
    expect(authorizeEndpoint).toHaveBeenCalledWith('tenant', 'viewer', 'endpoint', true);
  });

  it('requires the project role before a tenant-authenticated caller cancels a cloud run', async () => {
    const cancelRun = mock(async () => ({}));
    const authorizeRun = mock(async () => {
      throw new Error('Project permission denied');
    });
    const controller = new CloudControlPlaneController(
      { cancelRun, authorizeRun } as any,
      {} as any,
      { require: async () => ({ tenantId: 'tenant', userId: 'viewer' }) } as any,
    );
    await expect(controller.cancel('Bearer session', 'tenant', 'run')).rejects.toThrow('Project permission denied');
    expect(authorizeRun).toHaveBeenCalledWith('tenant', 'viewer', 'run', true);
    expect(cancelRun).not.toHaveBeenCalled();
  });
});
