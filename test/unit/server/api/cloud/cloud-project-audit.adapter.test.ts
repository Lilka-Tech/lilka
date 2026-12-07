import { expect, mock, test } from 'bun:test';
import { CloudProjectAuditAdapter } from '@/server/apps/coding-agents/cloud/outbound/cloud-project-audit.adapter';

test('cloud audit persists the tenant, actor, action and project details as bound parameters', async () => {
  const query = mock(async (_sql: string, _parameters: unknown[]) => []);
  const adapter = new CloudProjectAuditAdapter({ query } as never);
  await adapter.record({ tenantId: 'tenant', actorId: 'user', projectId: 'project', action: 'cloud_project.published', details: { files: 3 } });
  expect(query.mock.calls[0]?.[0]).toContain('INSERT INTO cloud_audit_event');
  expect(query.mock.calls[0]?.[1]).toEqual(['tenant', 'cloud_project.published', 'user', JSON.stringify({ projectId: 'project', files: 3 })]);
});

test('cloud audit persistence errors reject the calling operation', async () => {
  const failure = new Error('audit storage unavailable');
  const adapter = new CloudProjectAuditAdapter({
    query: async () => {
      throw failure;
    },
  } as never);
  await expect(adapter.record({ tenantId: 'tenant', actorId: 'user', projectId: 'project', action: 'cloud_project.deleted', details: {} })).rejects.toBe(
    failure,
  );
});
