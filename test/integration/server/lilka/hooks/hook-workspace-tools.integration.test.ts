import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { HookTools } from '@/server/lilka/tools/outbound/tools/lilka/hook.tools';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('hook workspace tools persisted lifecycle', () => {
  let db: DataSource;
  const tools = new Map<string, ToolDefinition>();
  const actor = randomUUID();
  const project = randomUUID();
  const agent = randomUUID();
  beforeAll(async () => {
    db = await createLilkaSqliteDataSource().initialize();
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Hook tools fixture', ownerId: actor });
    await db.getRepository(AgentEntity).save({ id: agent, name: 'Hook tools agent', scopeProjectId: project });
    new HookTools(
      { register: (name: string, tool: ToolDefinition) => tools.set(name, tool) } as never,
      new HookConfigurationService(db),
      {
        execute: async () => ({ id: actor }),
      } as never,
      { execute: async (id: string) => db.getRepository(AgentEntity).findOneBy({ id: id as never }) } as never,
    ).registerAll();
  });
  afterAll(async () => {
    await db?.destroy();
  });
  async function run(name: string, input: unknown): Promise<any> {
    const execute = tools.get(name)?.execute;
    if (!execute) throw new Error(`Missing tool ${name}`);
    return execute({ input, __activeProjectId: project });
  }
  it('rejects another owned project through the dispatcher and preserves its hooks', async () => {
    const otherProject = randomUUID();
    const otherAgent = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: otherProject, name: 'Other owned project', ownerId: actor });
    await db.getRepository(AgentEntity).save({ id: otherAgent, name: 'Other agent', scopeProjectId: otherProject });
    const service = new HookConfigurationService(db);
    const draft = {
      owner: { type: 'project' as const, id: otherProject },
      event: 'session_start' as const,
      resolution: 'compose' as const,
      enabled: true,
      order: 0,
      condition: null,
      actions: [
        {
          config: {
            id: randomUUID(),
            kind: 'transform' as const,
            enabled: true,
            order: 0,
            condition: null,
            transform: { type: 'transform' as const, id: 'rtk' as const },
            config: {},
          },
          failurePolicy: { kind: 'continue' as const },
        },
      ],
    };
    const existing = await service.create(actor, draft);
    const dispatcher = new WorkspaceToolDispatcher({ debug() {}, error() {} } as never, { values: () => [...tools.values()] } as never);
    for (const [name, input] of [
      ['list_hooks', { owner: draft.owner }],
      ['create_hook', { draft }],
      ['update_hook', { id: existing.id, expectedRevision: 1, draft: { ...draft, owner: { type: 'project', id: project } } }],
      ['delete_hook', { id: existing.id, expectedRevision: 1 }],
      ['list_hooks', { owner: { type: 'agent', id: otherAgent } }],
      ['list_hooks', { owner: { type: 'user', id: actor } }],
      ['inspect_hook_executions', { projectId: otherProject }],
      ['preview_effective_hooks', { owners: { user: actor, project, agent: otherAgent }, event: 'session_start' }],
    ] as const) {
      const result = await dispatcher.execute(name, { input }, undefined, { projectId: project });
      expect(result).toMatchObject({ error: 'HOOK_PROJECT_SCOPE_FORBIDDEN' });
    }
    expect(await service.list(actor, draft.owner)).toMatchObject([{ id: existing.id, revision: 1 }]);
  });
  it('validates, saves, previews, updates with optimistic concurrency and deletes', async () => {
    const userPlan = await run('preview_effective_hooks', {
      owners: { user: actor, project, agent: '00000000-0000-0000-0000-000000000000' },
      event: 'session_start',
    });
    expect(userPlan.definitions).toEqual([]);
    const owner = { type: 'project', id: project };
    const draft = {
      owner,
      event: 'tool_calling_after',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      actions: [
        {
          config: { id: randomUUID(), kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'rtk' }, config: {} },
          failurePolicy: { kind: 'continue' },
        },
      ],
    };
    expect(await run('validate_hook_draft', { draft })).toMatchObject({ valid: true });
    const created = await run('create_hook', { draft });
    expect(await run('list_hooks', { owner })).toMatchObject([{ id: created.id, revision: 1 }]);
    const preview = await run('preview_effective_hooks', { owners: { user: actor, project, agent }, event: draft.event });
    expect(preview.definitions).toHaveLength(1);
    const updated = await run('update_hook', { id: created.id, expectedRevision: 1, draft: { ...draft, enabled: false } });
    expect(updated.revision).toBe(2);
    await expect(run('update_hook', { id: created.id, expectedRevision: 1, draft })).rejects.toThrow();
    expect(await run('inspect_hook_executions', { projectId: project })).toMatchObject({ items: [], nextCursor: null });
    expect(await run('hook_migration_diagnostics', { owner })).toBeArray();
    await run('delete_hook', { id: created.id, expectedRevision: 2 });
    expect(await run('list_hooks', { owner })).toEqual([]);
    await expect(run('list_hooks', { owner: { type: 'project', id: randomUUID() } })).rejects.toThrow('HOOK_PROJECT_SCOPE_FORBIDDEN');
  });
});
