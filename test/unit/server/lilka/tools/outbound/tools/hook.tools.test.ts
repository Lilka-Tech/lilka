import { describe, expect, it, mock } from 'bun:test';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { HOOK_WORKSPACE_TOOL_NAMES, HookTools } from '@/server/lilka/tools/outbound/tools/lilka/hook.tools';

const actor = '11111111-1111-4111-8111-111111111111';
const project = '22222222-2222-4222-8222-222222222222';
const agent = '33333333-3333-4333-8333-333333333333';
const id = '44444444-4444-4444-8444-444444444444';
function setup() {
  const tools = new Map<string, ToolDefinition>();
  const hooks = Object.fromEntries(
    ['readDefinition', 'list', 'validate', 'create', 'update', 'delete', 'preview', 'executions', 'diagnostics'].map((name) => [
      name,
      mock(async () => ({ name })),
    ]),
  );
  hooks.readDefinition.mockImplementation(async () => ({ ownerType: 'project', ownerId: project }));
  const agents = { execute: mock(async () => ({ scopeProjectId: project })) };
  new HookTools(
    {
      register: (name: string, value: ToolDefinition) => tools.set(name, value),
    } as any,
    hooks as any,
    { execute: async () => ({ id: actor }) } as any,
    agents as any,
  ).registerAll();
  return {
    tools,
    hooks,
    agents,
    run: (name: string, input: unknown) => tools.get(name)!.execute!({ input, __activeProjectId: project }),
  };
}

describe('native hook workspace tools', () => {
  it('rejects cross-project and user owners before invoking services', async () => {
    const { run, hooks, agents, tools } = setup();
    await expect(tools.get('list_hooks')!.execute!({ input: { owner: { type: 'project', id: project } } })).rejects.toThrow('active project');
    for (const owner of [
      { type: 'project', id },
      { type: 'user', id: actor },
    ]) {
      await expect(run('list_hooks', { owner })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
      await expect(run('hook_migration_diagnostics', { owner })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    }
    agents.execute.mockImplementation(async () => ({ scopeProjectId: id }));
    await expect(run('list_hooks', { owner: { type: 'agent', id: agent } })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    await expect(run('inspect_hook_executions', { projectId: id })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    expect(hooks.list).not.toHaveBeenCalled();
    expect(hooks.executions).not.toHaveBeenCalled();
  });
  it('checks persisted owner before update or deletion', async () => {
    const { run, hooks } = setup();
    hooks.readDefinition.mockImplementation(async () => ({ ownerType: 'project', ownerId: id }));
    await expect(run('delete_hook', { id, expectedRevision: 1 })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    hooks.readDefinition.mockImplementation(async () => ({ ownerType: 'user', ownerId: actor }));
    await expect(run('delete_hook', { id, expectedRevision: 1 })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    expect(hooks.delete).not.toHaveBeenCalled();
  });
  it('rejects mixed project preview scopes', async () => {
    const { run, hooks, agents } = setup();
    const input = { owners: { user: actor, project: id, agent }, event: 'session_start' };
    await expect(run('preview_effective_hooks', input)).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    agents.execute.mockImplementation(async () => ({ scopeProjectId: id }));
    await expect(run('preview_effective_hooks', { ...input, owners: { ...input.owners, project } })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
    expect(hooks.preview).not.toHaveBeenCalled();
  });
  it('registers the complete hook configuration surface with explicit effects', () => {
    const { tools } = setup();
    expect([...tools.keys()]).toEqual([...HOOK_WORKSPACE_TOOL_NAMES]);
    for (const tool of tools.values()) expect(typeof tool.readOnly).toBe('boolean');
    expect(tools.get('create_hook')?.readOnly).toBe(false);
    expect(tools.get('preview_effective_hooks')?.readOnly).toBe(true);
  });
  it('uses the authenticated settings actor and dispatches read operations', async () => {
    const { run, hooks } = setup();
    const owner = { type: 'project', id: project };
    await run('list_hooks', { owner });
    await run('hook_migration_diagnostics', { owner });
    await run('inspect_hook_executions', {
      projectId: project,
      cursor: '20',
      limit: 10,
    });
    expect(hooks.list).toHaveBeenCalledWith(actor, owner);
    expect(hooks.diagnostics).toHaveBeenCalledWith(actor, owner);
    expect(hooks.executions).toHaveBeenCalledWith(actor, project, '20', 10);
  });
  it('validates, creates and updates complete drafts through the existing service', async () => {
    const { run, hooks } = setup();
    const draft = {
      owner: { type: 'project', id: project },
      event: 'session_start',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      actions: [
        {
          config: {
            id,
            enabled: true,
            order: 0,
            condition: null,
            kind: 'tool',
            tool: { type: 'tool', id: 'file_read' },
            inputTemplate: '{}',
          },
          failurePolicy: { kind: 'stop' },
          parallel: false,
        },
      ],
    };
    await run('validate_hook_draft', { draft });
    await run('create_hook', { draft });
    await run('update_hook', { id, expectedRevision: 3, draft });
    expect(hooks.validate).toHaveBeenCalledWith(actor, draft);
    expect(hooks.create).toHaveBeenCalledWith(actor, draft);
    expect(hooks.update).toHaveBeenCalledWith(actor, id, 3, draft);
    await expect(run('update_hook', { id, draft })).rejects.toThrow();
  });
  it('requires observed revisions and preserves service conflicts', async () => {
    const { run, hooks } = setup();
    await expect(run('delete_hook', { id })).rejects.toThrow();
    expect(hooks.delete).not.toHaveBeenCalled();
    hooks.delete.mockImplementation(async () => {
      throw new Error('HOOK_REVISION_CONFLICT');
    });
    await expect(run('delete_hook', { id, expectedRevision: 2 })).rejects.toThrow('HOOK_REVISION_CONFLICT');
    expect(hooks.delete).toHaveBeenCalledWith(actor, id, 2);
  });
  it('rejects actor spoofing and inaccessible agent scopes before preview', async () => {
    const { run, hooks } = setup();
    const input = {
      owners: { user: actor, project, agent },
      event: 'session_start',
      metadata: {},
    };
    await expect(
      run('preview_effective_hooks', {
        ...input,
        owners: { ...input.owners, user: id },
      }),
    ).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    hooks.list.mockImplementation(async () => {
      throw new Error('HOOK_OWNER_FORBIDDEN');
    });
    await expect(run('preview_effective_hooks', input)).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    expect(hooks.preview).not.toHaveBeenCalled();
  });
  it('previews authorized scopes without executing actions', async () => {
    const { run, hooks } = setup();
    const input = {
      owners: { user: actor, project, agent },
      event: 'session_start',
      metadata: {},
    };
    await run('preview_effective_hooks', input);
    expect(hooks.list).toHaveBeenCalledWith(actor, {
      type: 'agent',
      id: agent,
    });
    expect(hooks.preview).toHaveBeenCalledWith(actor, input);
    expect(hooks.create).not.toHaveBeenCalled();
  });
  it('requires a draft for simulation', async () => {
    const { run, hooks } = setup();
    await expect(
      run('simulate_hook_draft', {
        owners: { user: actor, project, agent },
        event: 'session_start',
      }),
    ).rejects.toThrow();
    expect(hooks.preview).not.toHaveBeenCalled();
  });
});
