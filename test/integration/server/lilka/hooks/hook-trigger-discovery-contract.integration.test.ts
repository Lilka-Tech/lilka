import { expect, it } from 'bun:test';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { HookTools } from '@/server/lilka/tools/outbound/tools/lilka/hook.tools';
import { TriggerTools } from '@/server/lilka/tools/outbound/tools/lilka/trigger.tools';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';

const logger = { info() {}, debug() {}, warn() {}, error() {} } as any;
const project = '10000000-0000-4000-8000-000000000001';
const actor = '10000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000003';
it('executes the nine previously incompatible Hook/Trigger schemas through production Discovery and blocks invalid args before handlers', async () => {
  const definitions = new Map<string, any>();
  const registry = {
    register: (name: string, value: any) => definitions.set(name, value),
    get: (name: string) => definitions.get(name),
    values: () => [...definitions.values()],
  } as any;
  let effects = 0;
  const hit = async () => {
    effects++;
    return { id };
  };
  new HookTools(
    registry,
    { validate: hit, create: hit, update: hit, preview: hit, readDefinition: async () => ({ ownerType: 'project', ownerId: project }) } as any,
    { execute: async () => ({ id: actor }) } as any,
    {} as any,
  ).registerAll();
  new TriggerTools(
    registry,
    {} as any,
    { execute: hit } as any,
    { execute: hit } as any,
    { execute: hit } as any,
    { execute: hit } as any,
    new WorkspaceToolsMappers(),
  ).registerAll();
  const discovery = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any);
  const draft = {
    owner: { type: 'project', id: project },
    event: 'session_start',
    resolution: 'compose',
    enabled: true,
    order: 0,
    condition: { op: 'all', conditions: [{ op: 'eq', path: 'operation.kind', value: 'assembly' }] },
    actions: [
      {
        config: { id, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'rtk' }, config: {} },
        failurePolicy: { kind: 'continue' },
      },
    ],
  };
  const preview = { owners: { user: actor, project, agent: '00000000-0000-0000-0000-000000000000' }, event: 'session_start' };
  const cases = {
    validate_hook_draft: { input: { draft } },
    create_hook: { input: { draft } },
    update_hook: { input: { draft, id, expectedRevision: 1 } },
    preview_effective_hooks: { input: preview },
    simulate_hook_draft: { input: { ...preview, draft } },
    create_trigger: { type: 'cron', cronExpression: '* * * * *', agentId: id },
    update_trigger: { id, name: 'Changed' },
    delete_trigger: { id },
    cancel_trigger: { id },
  };
  for (const [name, payload] of Object.entries(cases)) {
    const before = effects;
    const result = (await discovery.execute(name, payload, [name], undefined, [], { executionScope: { projectId: project } })) as any;
    expect(result.error).toBeUndefined();
    expect(effects).toBe(before + 1);
    const invalid = (await discovery.execute(name, { input: { draft: {} }, id: 42 }, [name], undefined, [], { executionScope: { projectId: project } })) as any;
    expect(invalid.code).toBe('TOOL_VALIDATION_ERROR');
    expect(effects).toBe(before + 1);
  }
});

it('propagates discovery validation failure through Hook stop policy without executing the tool', async () => {
  const { HookLifecycleActionExecutor } = await import('@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor');
  const { HookRuntimeCoordinator } = await import('@/server/lilka/hooks/application/runtime');
  const definitions = new Map<string, any>();
  let effects = 0;
  let received: any;
  definitions.set('strict-tool', {
    name: 'strict-tool',
    group: 'workspace',
    description: 'fixture',
    parametersSchema: { type: 'object', properties: { n: { type: 'integer', minimum: 1 } }, required: ['n'] },
    execute: async (args: any) => {
      effects++;
      received = args;
      return {};
    },
  });
  const registry = { get: (name: string) => definitions.get(name), values: () => [...definitions.values()] } as any;
  const discovery = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any);
  const executor = Object.create(HookLifecycleActionExecutor.prototype) as any;
  executor.dataSource = {
    getRepository: () => ({ findOneBy: async () => ({ id, name: 'strict-tool', kind: 'builtin', projectId: project }), exist: async () => true }),
  };
  executor.tools = registry;
  executor.discovery = discovery;
  const action = {
    id,
    applicable: true,
    expression: 'always',
    config: { id, kind: 'tool', enabled: true, order: 0, condition: null, tool: { type: 'tool', id }, inputTemplate: '{"n":0}' },
    failurePolicy: { kind: 'stop' },
  };
  const events: any[] = [];
  await expect(
    new HookRuntimeCoordinator().execute({
      plan: { event: 'session_start', revision: '1', definitions: [{ id, actions: [action] }] },
      state: {},
      executeAction: (value) =>
        executor.execute(value, { boundary: 'run', phase: 'before', operationId: id, planRevision: 0 }, { user: actor, project, agent: id }, {}),
      onEvent: (value) => {
        events.push(value);
      },
    }),
  ).rejects.toThrow('HOOK_TOOL_EXECUTION_FAILED');
  expect(effects).toBe(0);
  expect(events.find((event) => event.status === 'failed')?.errorCode).toBe('HOOK_TOOL_EXECUTION_FAILED');
  action.config.inputTemplate = '{"n":1}';
  await executor.execute(
    action,
    { boundary: 'context', phase: 'before', operationId: id, planRevision: 0, conversationId: 'conversation-A', taskId: 'task-A' },
    { user: actor, project, agent: id },
    {},
  );
  expect(received).toMatchObject({ __activeProjectId: project, __activeAgentId: id, __activeConversationId: 'conversation-A', __activeTaskId: 'task-A' });
  expect(effects).toBe(1);
});

it('carries conversation and task identity from context assembly to Hook execution scope', async () => {
  const { ScopedConversationContextPlanExecutor } = await import('@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor');
  const events: any[] = [];
  const executor = new ScopedConversationContextPlanExecutor(
    {
      execute: async (event: any, state: any) => {
        events.push(event);
        return state;
      },
    } as any,
    {} as any,
  );
  await executor.execute({ projectId: project, agentId: id, conversationId: 'conversation-A', taskId: 'task-A', prompt: 'fixture', cwd: '/tmp' });
  expect(events.map(({ conversationId, taskId }) => ({ conversationId, taskId }))).toEqual([
    { conversationId: 'conversation-A', taskId: 'task-A' },
    { conversationId: 'conversation-A', taskId: 'task-A' },
  ]);
});

it('advertises and validates sleep bounds and mutually exclusive timing before creating a trigger', async () => {
  const { ScheduleTools } = await import('@/server/lilka/tools/outbound/tools/lilka/schedule.tools');
  const definitions = new Map<string, any>();
  const registry = {
    register: (name: string, value: any) => definitions.set(name, value),
    get: (name: string) => definitions.get(name),
    values: () => [...definitions.values()],
  } as any;
  let creates = 0;
  new ScheduleTools(
    registry,
    {
      execute: async () => {
        creates++;
        return { id };
      },
    } as any,
    {} as any,
    {} as any,
  ).registerAll();
  const discovery = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any);
  const context = { executionScope: { projectId: project, conversationId: actor, agentId: id } };
  for (const args of [{ delayMinutes: 0 }, { delayMinutes: -1 }, { delayMinutes: 525601 }, {}, { delayMinutes: 1, cronExpression: '* * * * *' }]) {
    expect(await discovery.execute('schedule_sleep', args, ['schedule_sleep'], undefined, [], context)).toMatchObject({ code: 'TOOL_VALIDATION_ERROR' });
  }
  expect(creates).toBe(0);
  expect(await discovery.execute('schedule_sleep', { delayMinutes: 0.1 }, ['schedule_sleep'], undefined, [], context)).toMatchObject({
    success: true,
    action: 'scheduled',
  });
  expect(creates).toBe(1);
});
