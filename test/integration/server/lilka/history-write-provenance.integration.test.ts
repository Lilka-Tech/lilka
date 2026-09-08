import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';

it('preserves retry identity and creates verified cross-batch contributions without another provider write', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [MemoryCurationWriteEntity], synchronize: true }).initialize();
  try {
    const principalId = randomUUID();
    const authority = { principalId, batchId: randomUUID(), target: { type: MemoryStoreScopeType.USER, id: principalId } };
    const tasks = { findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: authority } }) };
    const repo = db.getRepository(MemoryCurationWriteEntity);
    const audit = new MemoryCurationAuditService(repo, tasks as any);
    const write = mock(async () => ({ page: 'fact' }));
    const firstSource = randomUUID();
    const secondSource = randomUUID();
    const input = {
      taskId: randomUUID(),
      backend: MemoryBackendKind.OPERATIONAL,
      scopeType: MemoryStoreScopeType.USER,
      operation: 'memory_write_page',
      args: { path: 'fact', body: 'A fact' },
      sourceIds: [firstSource],
      write,
    };
    await audit.execute(input);
    await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [secondSource] });
    await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [firstSource, secondSource] });
    expect(write).toHaveBeenCalledTimes(1);
    const rows = await repo.find();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.sourceIds).toEqual([firstSource, secondSource].sort());
    expect(rows[0]?.status).toBe('completed');
    expect(rows[0]?.batchId).toBe(authority.batchId);
    authority.batchId = randomUUID();
    const thirdSource = randomUUID();
    const verifyExisting = mock(async (candidate: MemoryCurationWriteEntity) => {
      expect(candidate.id).toBe(rows[0]!.id);
      return { body: 'A fact' };
    });
    await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [thirdSource], verifyExisting });
    expect(write).toHaveBeenCalledTimes(1);
    expect(verifyExisting).toHaveBeenCalledTimes(1);
    const contributions = await repo.find();
    expect(contributions).toHaveLength(2);
    const linked = contributions.find((row) => row.batchId === authority.batchId)!;
    expect(linked.sourceIds).toEqual([thirdSource]);
    expect(linked.status).toBe('completed');
    authority.batchId = randomUUID();
    await expect(
      audit.execute({
        ...input,
        taskId: randomUUID(),
        verifyExisting: async () => {
          throw new Error('Provider changed');
        },
      }),
    ).rejects.toThrow('Provider changed');
    expect(await repo.count()).toBe(2);
    expect(write).toHaveBeenCalledTimes(1);
    authority.batchId = randomUUID();
    await expect(
      audit.execute({
        ...input,
        taskId: randomUUID(),
        verifyExisting: async () => ({ body: 'A fact' }),
        validateReusePublication: async (manager) => {
          expect(manager.queryRunner?.isTransactionActive).toBe(true);
          throw new Error('Evidence changed before provenance publication');
        },
      }),
    ).rejects.toThrow('Evidence changed');
    expect(await repo.count()).toBe(2);
    authority.batchId = randomUUID();
    await expect(
      audit.execute({
        ...input,
        taskId: randomUUID(),
        verifyExisting: async (candidate) => {
          await repo.update(candidate.id, { supersededByBatchId: randomUUID() });
          return { body: 'A fact' };
        },
      }),
    ).rejects.toThrow('changed during provenance verification');
    expect(await repo.count()).toBe(2);
  } finally {
    await db.destroy();
  }
});
