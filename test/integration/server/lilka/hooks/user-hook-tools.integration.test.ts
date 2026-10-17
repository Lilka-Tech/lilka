import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { UserHookTools } from '@/server/lilka/tools/outbound/tools/lilka/user-hook.tools';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('explicit user hook capability', () => {
  let db: DataSource;
  let tool: ToolDefinition;
  let service: HookConfigurationService;
  const actor = randomUUID();
  const owner = { type: 'user', id: actor };
  const draft = {
    owner,
    event: 'session_start',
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
  beforeAll(async () => {
    db = await createLilkaSqliteDataSource().initialize();
    service = new HookConfigurationService(db);
    new UserHookTools(
      {
        register: (_: string, value: ToolDefinition) => {
          tool = value;
        },
      } as never,
      service,
      { execute: async () => ({ id: randomUUID(), activeAccountId: actor }) } as never,
    ).registerAll();
  });
  afterAll(async () => {
    await db?.destroy();
  });
  const run = (input: Record<string, unknown>): Promise<any> => tool.execute!(input);
  it('requires an explicit group and preserves native user lifecycle and revisions', async () => {
    expect(tool.group).toBe('user_hooks');
    expect(await run({ operation: 'validate', draft })).toMatchObject({ valid: true });
    const created = await run({ operation: 'create', draft, __activeProjectId: randomUUID() });
    expect(created).toMatchObject({ ownerType: 'user', ownerId: actor });
    expect(await run({ operation: 'list' })).toHaveLength(1);
    expect(await run({ operation: 'diagnostics' })).toBeArray();
    await expect(run({ operation: 'update', id: created.id, draft })).rejects.toThrow('HOOK_ID_AND_REVISION_REQUIRED');
    await run({ operation: 'update', id: created.id, expectedRevision: 1, draft: { ...draft, enabled: false } });
    await expect(run({ operation: 'delete', id: created.id, expectedRevision: 1 })).rejects.toThrow();
    await run({ operation: 'delete', id: created.id, expectedRevision: 2 });
    expect(await run({ operation: 'list' })).toEqual([]);
  });
  it('rejects owner spoofing and project hook mutation even when the actor owns the project', async () => {
    await expect(run({ operation: 'create', draft: { ...draft, owner: { type: 'user', id: randomUUID() } } })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    const project = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Owned user fixture', ownerId: actor });
    const projectDraft = { ...draft, owner: { type: 'project', id: project } } as any;
    const saved = await service.create(actor, projectDraft);
    await expect(run({ operation: 'create', draft: projectDraft })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    await expect(run({ operation: 'delete', id: saved.id, expectedRevision: 1 })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    await expect(run({ operation: 'update', id: saved.id, expectedRevision: 1, draft })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
  });
});
