import { afterEach, beforeEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';

let db: DataSource;
let service: AcpRegistryBindingsService;
let account: string | null;
const cursorId = '00000000-0000-4000-8000-000000000041';
const codexId = '00000000-0000-4000-8000-000000000042';
beforeEach(async () => {
  db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [AcpProviderEntity], synchronize: true });
  await db.initialize();
  account = 'account-one';
  service = new AcpRegistryBindingsService(db, { execute: async () => ({ id: 'desktop', activeAccountId: account }) } as never);
  await service.onModuleInit();
  await db.getRepository(AcpProviderEntity).save([
    { id: cursorId, name: 'Cursor', registryId: 'cursor', command: 'cursor' },
    { id: codexId, name: 'Codex', registryId: 'codex', command: 'codex' },
  ] as AcpProviderEntity[]);
});
afterEach(async () => {
  await db.destroy();
});
it('persists many registry choices per account and never follows recursive aliases', async () => {
  await service.set('Cursor', codexId);
  await service.set('opencode', codexId);
  expect((await service.resolve('cursor', cursorId))?.id).toBe(codexId);
  await service.set('codex', cursorId);
  expect((await service.resolve('cursor'))?.id).toBe(codexId);
  account = 'account-two';
  expect(await service.list()).toEqual([]);
  expect((await service.resolve('cursor'))?.id).toBe(cursorId);
  account = 'account-one';
  expect(await service.list()).toHaveLength(3);
});
it('reports a removed explicit target instead of silently choosing a different backend', async () => {
  await service.set('cursor', codexId);
  await db.getRepository(AcpProviderEntity).delete(codexId);
  await expect(service.resolve('cursor', cursorId)).rejects.toThrow('removido');
  await service.set('cursor', null);
  expect((await service.resolve('cursor'))?.id).toBe(cursorId);
});
it('preserves explicitly selected project connections despite a different profile preference', async () => {
  await service.set('cursor', codexId);
  const cursor = await db.getRepository(AcpProviderEntity).findOneByOrFail({ id: cursorId });
  for (const projectId of ['one', 'two']) {
    const original = {
      id: `agent-${projectId}`,
      scopeProjectId: projectId,
      systemPrompt: 'Lilka-owned',
      toolCallPermissions: [],
      acpOptions: { cursorOnly: true },
      executionSequence: [{ type: 'acp', id: cursorId }],
      resolvedExecutionSequence: [{ type: 'acp', id: cursorId, entity: cursor }],
    } as unknown as AgentEntity;
    const resolved = await service.resolveAgent(original);
    expect(resolved.resolvedExecutionSequence?.[0].id).toBe(cursorId);
    expect(resolved.id).toBe(original.id);
    expect(resolved.systemPrompt).toBe(original.systemPrompt);
    expect(resolved.toolCallPermissions).toBe(original.toolCallPermissions);
    expect(resolved.acpOptions).toEqual({ cursorOnly: true });
    expect(original.resolvedExecutionSequence?.[0].id).toBe(cursorId);
    expect(original.acpOptions).toEqual({ cursorOnly: true });
  }
});

it('does not switch concrete connections after account preferences change', async () => {
  await service.set('cursor', codexId);
  const source = await db.getRepository(AcpProviderEntity).findOneByOrFail({ id: cursorId });
  const sourceAgent = {
    executionSequence: [
      { type: 'acp', id: cursorId },
      { type: 'acp', id: cursorId },
    ],
    resolvedExecutionSequence: [
      { type: 'acp', id: cursorId, entity: source },
      { type: 'acp', id: cursorId, entity: source },
    ],
  } as unknown as AgentEntity;
  const list = service.list.bind(service);
  service.list = async () => {
    const captured = await list();
    account = 'new-account';
    return captured;
  };
  const resolved = await service.resolveAgent(sourceAgent);
  expect(resolved.resolvedExecutionSequence?.map((entry) => entry.id)).toEqual([cursorId, cursorId]);
});

it('keeps the captured choice stable after account switching', async () => {
  await service.set('cursor', codexId);
  const captured = await service.captureResolver();
  account = 'other-account';
  await service.set('cursor', cursorId);
  expect((await captured.resolve('cursor'))?.id).toBe(codexId);
  account = 'account-one';
  expect((await service.resolve('cursor'))?.id).toBe(codexId);
});


it('keeps an ACP inside a custom model on its selected connection', async () => {
  await service.set('cursor', codexId);
  const selected = await db.getRepository(AcpProviderEntity).findOneByOrFail({ id: cursorId });
  const resolved = await service.resolveAgent({
    executionSequence: [{ type: 'model', id: '00000000-0000-4000-8000-000000000099' }],
    resolvedExecutionSequence: [{ type: 'acp', id: cursorId, entity: selected }],
  } as any);
  expect(resolved.resolvedExecutionSequence?.[0].id).toBe(cursorId);
});
