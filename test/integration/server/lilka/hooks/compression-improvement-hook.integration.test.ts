import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { decodeCompressionHookSelection } from '@/server/lilka/messages/domain/services/compression-hook-selection';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ImprovementTools } from '@/server/lilka/tools/outbound/tools/lilka/improvement.tools';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

describe('compression improvement Hook', () => {
  let db: DataSource;
  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  });
  afterAll(() => db.destroy());

  it('edits the Project compression Action with revision safety and applies its prompt to the captured selector', async () => {
    const projectId = randomUUID();
    const agentId = randomUUID();
    const actionId = randomUUID();
    const config = {
      id: actionId,
      kind: 'transform' as const,
      enabled: true,
      order: 0,
      condition: null,
      transform: { type: 'transform' as const, id: 'compression' },
      config: {},
    };
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        boundary: 'context',
        phase: 'before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: null,
      },
      [{ id: actionId, kind: 'transform', enabled: true, order: 0, condition: null, config, failurePolicy: { kind: 'continue' }, revision: 1 }],
    );
    const registered = new Map<string, { execute: (input: unknown, signal?: AbortSignal, scope?: unknown) => Promise<unknown> }>();
    new ImprovementTools({ register: (name: string, tool: unknown) => registered.set(name, tool as never) } as never, {} as never, db).registerAll();
    const scope = { projectId, agentId };
    const read = (await registered.get('read_compression_prompt')!.execute({}, undefined, scope)) as { revision: string; prompt: string };
    expect(read.prompt.length).toBeGreaterThan(0);
    const updated = (await registered
      .get('update_compression_prompt')!
      .execute({ prompt: 'Keep decisions and open questions.', expectedRevision: read.revision, reason: 'verified' }, undefined, scope)) as {
      revision: string;
      updated: boolean;
    };
    expect(updated).toEqual({ revision: `${actionId}:2`, updated: true });
    await expect(
      registered.get('update_compression_prompt')!.execute({ prompt: 'stale', expectedRevision: read.revision, reason: 'stale' }, undefined, scope),
    ).rejects.toThrow('HOOK_REVISION_CONFLICT');
    const stored = await db.getRepository(HookActionEntity).findOneByOrFail({ id: actionId });
    expect(stored.config).toMatchObject({ config: { systemPrompt: 'Keep decisions and open questions.' } });
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), { content }) as HookLifecycleActionExecutor;
    const result = await executor.execute(
      { id: actionId, applicable: true, expression: 'always', failurePolicy: { kind: 'continue' }, config: stored.config },
      { boundary: 'context', phase: 'before', operationId: 'compression', planRevision: 1, operationKind: 'compression' },
      { user: randomUUID(), project: projectId, agent: agentId },
      {},
    );
    const reference = (result.effects?.[0] as { contentRef: string }).contentRef;
    expect(decodeCompressionHookSelection(content.take(reference))).toEqual({ systemPrompt: 'Keep decisions and open questions.' });
  });
});
