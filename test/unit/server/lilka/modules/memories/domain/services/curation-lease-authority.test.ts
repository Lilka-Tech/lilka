import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

it('rejects a previous task after the same batch is reserved by a retry', async () => {
  const principalId = randomUUID();
  const oldAuthority = { principalId, target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1, leaseToken: randomUUID() };
  let taskAuthority = oldAuthority;
  let status = 'running';
  const batch = {
    authority: { ...oldAuthority },
    state: 'running',
    leaseToken: oldAuthority.leaseToken,
    leaseUntil: new Date(Date.now() + 60_000),
    purpose: 'chronicle',
    sources: [],
  };
  const service = new CurationSourceAccessService(
    {
      getRepository: (entity: unknown) => ({
        findOneBy: async () => (entity === TaskEntity ? { status, triggerExecution: { curation: taskAuthority } } : batch),
      }),
    } as any,
    { principal: async () => principalId, setting: async () => ({ version: 1, chroniclesEnabled: true, policy: {} }) } as any,
    {} as any,
  );
  await service.authorize('old-task');
  batch.leaseToken = randomUUID();
  batch.authority = { ...oldAuthority, leaseToken: batch.leaseToken };
  await expect(service.authorize('old-task')).rejects.toThrow('lease expired');
  taskAuthority = batch.authority;
  expect((await service.authorize('retry-task')).authority.leaseToken).toBe(batch.leaseToken);
  for (status of ['cancelled', 'failed', 'completed', 'pending']) {
    await expect(service.authorize('retry-task')).rejects.toThrow('active running task');
  }
});
