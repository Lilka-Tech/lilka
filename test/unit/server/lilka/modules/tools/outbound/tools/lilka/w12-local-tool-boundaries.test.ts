import { expect, it, mock } from 'bun:test';
import { TaskTools } from '@/server/lilka/tools/outbound/tools/lilka/task.tools';
import { TriggerTools } from '@/server/lilka/tools/outbound/tools/lilka/trigger.tools';

it('create_task remains local and cannot accept a caller-supplied cloud or entitlement override', async () => {
  const definitions = new Map<string, any>();
  const execute = mock(async (input: any) => ({ task: { id: 'fixture-task', status: 'pending', ...input } }));
  const tools = new TaskTools(
    { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
    {} as any,
    { execute } as any,
    {} as any,
    {} as any,
    {} as any,
  );
  tools.registerAll();
  const definition = definitions.get('create_task');
  expect(definition.parametersSchema.properties).not.toHaveProperty('executionVenue');
  expect(definition.parametersSchema.properties).not.toHaveProperty('platformAuth');
  await definition.execute({
    type: 'agency',
    agencyId: 'fixture-agency',
    __activeProjectId: 'trusted-project',
    executionVenue: 'cloud',
    platformAuth: { accessToken: 'forged', tenantId: 'forged' },
    plan: 'pro',
    entitled: true,
  });
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({ executionVenue: 'local', projectId: 'trusted-project' }));
  expect(execute.mock.calls[0][0]).toHaveProperty('autoStart', true);
  expect(execute.mock.calls[0][0]).not.toHaveProperty('platformAuth');
  expect(execute.mock.calls[0][0]).not.toHaveProperty('plan');
  expect(execute.mock.calls[0][0]).not.toHaveProperty('entitled');
});

it('removes execute_task and scopes task comments to the active project', async () => {
  const definitions = new Map<string, any>();
  const task = { id: 'task-1', projectId: 'project-1' };
  const append = mock(async (input: any) => ({ id: 'comment-1', createdAt: new Date('2026-01-01T00:00:00Z'), ...input }));
  const list = mock(async () => ({ comments: [], nextCursor: null }));
  new TaskTools(
    { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
    { findById: async () => task } as any,
    {} as any,
    {} as any,
    {} as any,
    { append, list } as any,
  ).registerAll();

  expect(definitions.has('execute_task')).toBe(false);
  await definitions.get('post_task_comments').execute({
    taskId: task.id,
    body: 'External review complete',
    __activeProjectId: task.projectId,
    __activeAgentId: 'agent-external',
  });
  expect(append).toHaveBeenCalledWith(
    expect.objectContaining({
      taskId: task.id,
      authorType: 'agent',
      authorId: 'agent-external',
      externalAgent: true,
    }),
  );

  await expect(definitions.get('list_task_comments').execute({ taskId: task.id, __activeProjectId: 'other-project' })).rejects.toThrow(
    'not found in the active project',
  );
  expect(list).not.toHaveBeenCalled();
});

it('desktop create_trigger rejects webhook rather than treating a forged Pro flag as cloud authorization', async () => {
  const definitions = new Map<string, any>();
  const create = mock(async () => ({ id: 'created' }));
  new TriggerTools(
    { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
    {} as any,
    { execute: create } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  ).registerAll();
  await expect(
    definitions.get('create_trigger').execute({ __activeProjectId: '11111111-1111-4111-8111-111111111111', type: 'webhook', plan: 'pro', entitled: true }),
  ).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
});
