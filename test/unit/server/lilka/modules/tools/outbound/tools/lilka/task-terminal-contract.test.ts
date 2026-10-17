import { expect, it } from 'bun:test';
import { TaskTools } from '@/server/lilka/tools/outbound/tools/lilka/task.tools';

const create = (status: string) => {
  const definitions = new Map<string, any>();
  new TaskTools(
    { register: (name: string, tool: any) => definitions.set(name, tool) } as any,
    { findById: async () => ({ id: 'task', type: 'raw', status }) } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  ).registerAll();
  return definitions;
};
for (const status of ['completed', 'failed', 'cancelled'])
  it(`ends wait immediately for terminal ${status}`, async () => {
    const tools = create(status);
    const before = Date.now();
    const result = await tools.get('wait_for_task').execute({ taskId: 'task', timeoutSeconds: 1, pollIntervalSeconds: 10 });
    expect(result).toMatchObject({ action: 'finished', status, timedOut: false });
    expect(Date.now() - before).toBeLessThan(200);
    expect(tools.get('list_tasks_by_status').parametersSchema.properties.status.enum).toContain(status);
  });
it('waits for the actual deadline when the poll interval exceeds the remaining timeout', async () => {
  const before = Date.now();
  const result = await create('pending').get('wait_for_task').execute({ taskId: 'task', timeoutSeconds: 1, pollIntervalSeconds: 10 });
  expect(result).toMatchObject({ action: 'timed_out', timedOut: true });
  expect(Date.now() - before).toBeGreaterThanOrEqual(990);
});
