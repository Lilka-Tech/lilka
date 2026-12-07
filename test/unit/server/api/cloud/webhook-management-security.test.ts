import { expect, it, mock } from 'bun:test';
import { WebhookManagementController } from '@/server/apps/coding-agents/cloud/inbound/webhook-management.controller';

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
  const { CloudControlPlaneController } = await import('@/server/apps/coding-agents/cloud/inbound/cloud-control-plane.controller');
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
