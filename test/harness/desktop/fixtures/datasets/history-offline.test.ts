import { expect, test } from 'bun:test';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { validateHistoryPrompt, visibleHistoryIndices } from '../../scenarios/history-ui.mjs';
import { prepareStoppedHistoryFixture } from './history-offline.mjs';

function schema(target: any) {
  return new EntitySchema({
    name: target.name,
    target,
    columns: Object.fromEntries(
      getMetadataArgsStorage()
        .columns.filter((column) => column.target === target)
        .map((column) => [
          column.propertyName,
          { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}), ...(column.mode === 'updateDate' ? { updateDate: true } : {}) },
        ]),
    ),
  } as any);
}
test('offline history10k preserves canonical IDs/checkpoint and private scope; cancellation rolls back all rows', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const dataRoot = process.env.LILKA_DATA_DIR,
    databasePath = path.join(dataRoot, `history-offline-${crypto.randomUUID()}.db`),
    db = await new DataSource({
      type: 'sqlite',
      database: databasePath,
      entities: [schema(MessageEntity), schema(ConversationEntity), ContextCheckpointEntity, ContextCheckpointPointerEntity],
      synchronize: true,
    }).initialize();
  const seeded = { projectId: crypto.randomUUID(), http: { agentId: crypto.randomUUID(), conversationId: crypto.randomUUID() } };
  try {
    await db
      .getRepository(ConversationEntity)
      .save({ id: seeded.http.conversationId, title: 'owned fixture', kind: 'chat', projectId: seeded.projectId, targetId: seeded.http.agentId } as any);
    let calls = 0;
    await expect(
      prepareStoppedHistoryFixture({
        databasePath,
        dataRoot,
        seeded,
        count: 10000,
        signal: {
          throwIfAborted() {
            if (++calls > 50) throw Error('fixture-cancelled');
          },
        },
      }),
    ).rejects.toThrow('fixture-cancelled');
    expect(await db.getRepository(MessageEntity).count()).toBe(0);
    const result = await prepareStoppedHistoryFixture({ databasePath, dataRoot, seeded, count: 10000 });
    expect(result.count).toBe(10000);
    expect(await db.getRepository(MessageEntity).count()).toBe(10000);
    expect(await db.getRepository(MessageEntity).count({ where: { contextExcluded: false } })).toBe(100);
    const checkpoint = await db.getRepository(ContextCheckpointEntity).findOneByOrFail({ id: result.checkpointId });
    expect(checkpoint.sourceReferences).toHaveLength(9900);
    expect(checkpoint.summary).toBe(result.checkpointSummary);
    expect(() => validateHistoryPrompt({ messages: [{ content: result.requiredPromptMarkers.join(' ') }] }, result)).not.toThrow();
    expect(() => validateHistoryPrompt({ messages: [{ content: result.requiredPromptMarkers.join(' ') + ' HISTORY_INDEX_00000' }] }, result)).toThrow(
      'EXCLUDED',
    );
    await expect(prepareStoppedHistoryFixture({ databasePath, dataRoot, seeded, count: 10000 })).rejects.toThrow('EMPTY_API_SEEDED_OWNER');
  } finally {
    await db.destroy();
  }
});
test('UI row identity rejects duplicates and unbounded histories', () => {
  expect(visibleHistoryIndices(['HISTORY_INDEX_00001', 'HISTORY_INDEX_00003'])).toEqual([1, 3]);
  expect(() => visibleHistoryIndices(['HISTORY_INDEX_00001', 'HISTORY_INDEX_00001'])).toThrow('UNBOUNDED_OR_DUPLICATE');
  expect(() => visibleHistoryIndices(Array.from({ length: 201 }, (_, index) => `HISTORY_INDEX_${String(index).padStart(5, '0')}`))).toThrow(
    'UNBOUNDED_OR_DUPLICATE',
  );
});
