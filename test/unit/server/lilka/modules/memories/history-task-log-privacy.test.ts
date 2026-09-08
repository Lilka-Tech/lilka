import { expect, it } from 'bun:test';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

it('keeps task evidence out of repository logs while preserving persistence payloads', async () => {
  const logs: string[] = [],
    writes: unknown[] = [];
  const secret = 'SYNTHETIC_PRIVATE_CAPTURE_DO_NOT_LOG';
  const repository = {
    create: (data: unknown) => data,
    save: async (data: any) => {
      writes.push(data);
      return Array.isArray(data) ? data.map((item) => ({ ...item, id: 'task' })) : { ...data, id: 'task' };
    },
    update: async (_id: string, data: unknown) => {
      writes.push(data);
    },
    findOne: async () => ({ id: 'task' }),
    find: async () => [],
  };
  const adapter = new TaskRepositoryAdapter({ debug: (value: string) => logs.push(value) } as any, repository as any);
  const input = { type: 'agency', input: secret, context: { evidence: secret }, attachments: [{ name: secret }], triggerExecution: { payload: secret } } as any;
  await adapter.create(input);
  await adapter.createMany([input]);
  await adapter.update({ id: 'task', input: secret, output: secret, context: { evidence: secret } } as any);
  await adapter.updateExecutionState('task', TaskStatus.COMPLETED, secret);
  expect(logs.join('\n')).not.toContain(secret);
  expect(logs.join('\n')).toContain('Updating task execution');
  expect(writes).toHaveLength(4);
  expect(JSON.stringify(writes)).toContain(secret);
});
