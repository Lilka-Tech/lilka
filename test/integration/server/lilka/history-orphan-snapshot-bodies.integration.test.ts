import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { removeUnreferencedHistorySnapshotBodies } from '@/server/lilka/memories/domain/services/history-orphan-snapshot-bodies';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('removes only selected unreferenced bodies and preserves shared or unrelated payloads', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [ContextSnapshotEntity, ContextSnapshotBodyEntity],
  }).initialize();
  try {
    const bodies = db.getRepository(ContextSnapshotBodyEntity),
      snapshots = db.getRepository(ContextSnapshotEntity);
    const shared = 'a'.repeat(64),
      orphan = 'b'.repeat(64),
      unrelated = 'c'.repeat(64);
    await bodies.save([shared, orphan, unrelated].map((digest) => ({ digest, content: 'synthetic', byteLength: 9 })));
    const snapshot = await snapshots.save({ traceId: 'independent-execution', bodyDigest: shared, context: null });
    await expect(removeUnreferencedHistorySnapshotBodies(db.manager, [orphan])).rejects.toThrow('transaction');
    await runSerializedTransaction(db, (manager) => removeUnreferencedHistorySnapshotBodies(manager, [shared, orphan, orphan]));
    expect(await bodies.count()).toBe(2);
    expect(await bodies.findOneBy({ digest: shared })).not.toBeNull();
    expect(await bodies.findOneBy({ digest: unrelated })).not.toBeNull();
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await manager.getRepository(ContextSnapshotEntity).delete(snapshot.id);
        await removeUnreferencedHistorySnapshotBodies(manager, [shared]);
        throw new Error('fixture interruption before commit');
      }),
    ).rejects.toThrow('interruption before commit');
    expect((await snapshots.findOneByOrFail({ id: snapshot.id })).bodyDigest).toBe(shared);
    expect((await bodies.findOneByOrFail({ digest: shared })).content).toBe('synthetic');
    await runSerializedTransaction(db, async (manager) => {
      await manager.getRepository(ContextSnapshotEntity).delete(snapshot.id);
      await removeUnreferencedHistorySnapshotBodies(manager, [shared]);
    });
    expect(await bodies.count()).toBe(1);
    expect(await bodies.findOneBy({ digest: unrelated })).not.toBeNull();
  } finally {
    await db.destroy();
  }
});
