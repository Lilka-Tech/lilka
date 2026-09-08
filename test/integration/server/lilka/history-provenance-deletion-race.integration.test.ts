import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';

it('does not publish reused provenance after deletion revokes its new source during provider verification', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      UserSettingsEntity,
      HistorySettingEntity,
      HistoryDeletionEntity,
      HistorySourceEntity,
      ChronicleEntity,
      CurationBatchEntity,
      MemoryCurationWriteEntity,
    ],
  }).initialize();
  try {
    const owner = randomUUID();
    await db.getRepository(UserSettingsEntity).save({ id: owner });
    await db.getRepository(HistorySettingEntity).save({
      principalId: owner,
      scopeType: 'user',
      scopeId: owner,
      deviceId: randomUUID(),
      version: 1,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      enabledAfter: new Date(),
    });
    const sources = db.getRepository(HistorySourceEntity);
    const makeSource = () =>
      sources.save({
        principalId: owner,
        deviceId: randomUUID(),
        sourceKey: randomUUID(),
        kind: 'conversation' as const,
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-08',
        textPath: 'fixture.json',
        byteSize: 10,
        state: 'available' as const,
      });
    const first = await makeSource(),
      second = await makeSource();
    const makeBatch = async (source: HistorySourceEntity) => {
      const id = randomUUID(),
        leaseToken = randomUUID();
      return db.getRepository(CurationBatchEntity).save({
        id,
        batchKey: id,
        purpose: 'memory',
        state: 'running',
        leaseToken,
        leaseUntil: new Date(Date.now() + 60000),
        authority: { principalId: owner, target: { type: MemoryStoreScopeType.USER, id: owner }, batchId: id, policyVersion: 1, leaseToken },
        sources: [{ id: source.id, hash: source.hash, kind: source.kind, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      });
    };
    let batch = await makeBatch(first);
    const writes = db.getRepository(MemoryCurationWriteEntity);
    const audit = new MemoryCurationAuditService(writes, {
      findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: batch.authority } }),
    } as any);
    const mutate = mock(async () => ({ body: 'fact' }));
    const base = {
      backend: MemoryBackendKind.OPERATIONAL,
      scopeType: MemoryStoreScopeType.USER,
      operation: 'memory_write_page',
      args: { path: 'notes/fact.md', body: 'fact' },
      write: mutate,
    };
    await audit.execute({ ...base, taskId: randomUUID(), sourceIds: [first.id] });
    batch = await makeBatch(second);
    const deletion = new HistoryDeletionService(db, { principal: async () => owner } as any, {} as any);
    await expect(
      audit.execute({
        ...base,
        taskId: randomUUID(),
        sourceIds: [second.id],
        verifyExisting: async () => {
          await deletion.request([second.id]);
          return { body: 'fact' };
        },
        validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [second.id]),
      }),
    ).rejects.toThrow('Curation changed');
    expect(await writes.count()).toBe(1);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect((await sources.findOneByOrFail({ id: first.id })).state).toBe('available');
    expect((await sources.findOneByOrFail({ id: second.id })).state).not.toBe('available');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('cancelled');
    const third = await makeSource();
    batch = await makeBatch(third);
    await audit.execute({
      ...base,
      taskId: randomUUID(),
      sourceIds: [third.id],
      verifyExisting: async () => ({ body: 'fact' }),
      validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [third.id]),
    });
    expect(await writes.count()).toBe(2);
    expect(mutate).toHaveBeenCalledTimes(1);
    const afterPublication = await deletion.request([third.id]);
    expect(afterPublication.providerOperations).toHaveLength(1);
    expect(afterPublication.providerOperations[0]?.retainedSourceIds).toEqual([first.id]);
    expect(afterPublication.providerOperations[0]?.removedSourceIds).toEqual([third.id]);
    const fourth = await makeSource();
    batch = await makeBatch(fourth);
    await expect(
      audit.execute({
        ...base,
        taskId: randomUUID(),
        sourceIds: [fourth.id],
        verifyExisting: async () => {
          await db.getRepository(UserSettingsEntity).update(owner, { activeAccountId: randomUUID() });
          return { body: 'fact' };
        },
        validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [fourth.id]),
      }),
    ).rejects.toThrow('Account changed');
    expect(await writes.count()).toBe(2);
    expect(mutate).toHaveBeenCalledTimes(1);
  } finally {
    await db.destroy();
  }
});
