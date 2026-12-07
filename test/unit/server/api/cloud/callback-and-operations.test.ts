import { afterEach, describe, expect, it, mock } from 'bun:test';
import { CallbackService } from '@/server/apps/coding-agents/cloud/domain/services/callback.service';
import { CloudKillSwitchService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-kill-switch.service';
import { CloudOperationsService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-operations.service';
import { WebhookSecurityService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-security.service';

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
