import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';

it('persists unknown-store blocking across tasks without blocking other providers or owners', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [MemoryCurationWriteEntity] }).initialize();
  try {
    const writes = db.getRepository(MemoryCurationWriteEntity);
    const owner = randomUUID();
    let targetOwner = owner;
    let batchId = randomUUID();
    const tasks = {
      findOne: async ({ where }: any) => ({
        id: where.id,
        triggerExecution: {
          id: randomUUID(),
          curation: { principalId: targetOwner, batchId, target: { type: 'user', id: targetOwner } },
        },
      }),
    } as any;
    let service = new MemoryCurationAuditService(writes, tasks);
    const input = {
      taskId: randomUUID(),
      backend: MemoryBackendKind.INVESTIGATIVE,
      scopeType: MemoryStoreScopeType.USER,
      operation: 'mempalace_add_drawer',
      args: { wing: 'personal', room: 'backup', content: 'Synthetic evidence' },
      sourceIds: [randomUUID()],
    };
    await expect(
      service.execute({
        ...input,
        write: async () => {
          throw new Error('Synthetic uncertain transport');
        },
      }),
    ).rejects.toThrow('Synthetic uncertain transport');
    const unresolved = await writes.findOneByOrFail({ scopeId: owner });
    expect(unresolved.status).toBe('unknown');
    // Fresh service and another task/batch must still observe the persisted gate.
    service = new MemoryCurationAuditService(writes, tasks);
    batchId = randomUUID();
    let mutations = 0;
    const write = async () => {
      mutations++;
      return { success: true };
    };
    await expect(service.execute({ ...input, taskId: randomUUID(), args: { ...input.args, source_file: 'changed' }, write })).rejects.toThrow(
      'store requires provider reconciliation',
    );
    expect(mutations).toBe(0);
    expect(await writes.count()).toBe(1);
    await service.execute({
      ...input,
      taskId: randomUUID(),
      backend: MemoryBackendKind.OPERATIONAL,
      operation: 'memory_write_page',
      args: { path: 'notes/synthetic.md', body: 'Synthetic' },
      write,
    });
    expect(mutations).toBe(1);
    targetOwner = randomUUID();
    await service.execute({ ...input, taskId: randomUUID(), write });
    expect(mutations).toBe(2);
    expect((await writes.findOneByOrFail({ id: unresolved.id })).status).toBe('unknown');
    expect(await writes.count()).toBe(3);
  } finally {
    await db.destroy();
  }
});
