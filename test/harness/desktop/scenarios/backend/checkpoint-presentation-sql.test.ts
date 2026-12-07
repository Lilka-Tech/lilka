import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';

test('SC13/SC21 checkpoint UI SQL pages and unicode ranges retain full canonical model summaries and source references', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `checkpoint-ui-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === ContextCheckpointEntity)
      .map((column) => [column.propertyName, { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}) }]),
  );
  const schema = new EntitySchema<ContextCheckpointEntity>({
    name: 'ContextCheckpointEntity',
    target: ContextCheckpointEntity,
    tableName: 'context_checkpoint_entity',
    columns: columns as any,
  });
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'checkpoints.db'), entities: [schema], synchronize: true }).initialize();
  try {
    const repo = db.getRepository(ContextCheckpointEntity);
    const owner = 'conversation-fixture';
    const summary = '🔬日本語 checkpoint '.repeat(2000);
    const refs = Array.from({ length: 1000 }, (_, n) => `message:${String(n).padStart(36, '0')}`);
    await repo.save(
      Array.from({ length: 100 }, (_, n) => ({
        id: `checkpoint-${n}`,
        ownerType: 'conversation',
        ownerId: owner,
        version: n + 1,
        idempotencyKey: String(n),
        reason: 'mid-generation',
        status: 'completed',
        sourceReferences: refs,
        retainedSourceReferences: [],
        summary,
        createdAt: new Date('2026-10-21T10:00:00Z'),
      })) as any,
    );
    const service = new ContextCheckpointService(
      { debug() {} } as any,
      db,
      repo,
      { findOne: async () => ({ activeCheckpointId: 'checkpoint-99', activeVersion: 100 }) } as any,
      {} as any,
    );
    const page = await service.presentationPage(owner);
    expect(page.checkpoints).toHaveLength(32);
    expect(page.nextVersion).toBe(69);
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(128 * 1024);
    expect(page.checkpoints.at(-1)).toMatchObject({
      version: 100,
      sourceMessageCount: 1000,
      coveredUntilMessageId: refs.at(-1)!.slice(8),
      detailAvailable: true,
    });
    expect(page.checkpoints[0].summary).not.toBe(summary);
    const older = await service.presentationPage(owner, page.nextVersion!);
    expect(older.checkpoints.at(-1)?.version).toBe(68);
    let offset = 0,
      restored = '';
    do {
      const range = await service.presentationRange(owner, 'checkpoint-99', 'summary', offset, 16384);
      expect(Buffer.byteLength(range.text)).toBeLessThanOrEqual(16384);
      restored += range.text;
      if (range.nextOffset === null) break;
      offset = range.nextOffset;
    } while (true);
    expect(restored).toBe(summary);
    await expect(service.presentationRange('foreign', 'checkpoint-99', 'summary')).rejects.toThrow('CHECKPOINT_NOT_IN_CONVERSATION');
    const canonical = await service.findActive('conversation', owner);
    expect(canonical?.summary).toBe(summary);
    expect(canonical?.sourceReferences).toEqual(refs);
    expect(canonical?.createdAt.toISOString()).toBe('2026-10-21T10:00:00.000Z');
  } finally {
    await db.destroy();
  }
});
