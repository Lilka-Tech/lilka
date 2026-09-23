import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';

it('persists assistant generation run identity with and without a model-call journal', async () => {
  const mapping = new EntitySchema({
    name: 'MessageEntity',
    target: MessageEntity,
    columns: {
      id: { type: String, primary: true, generated: 'uuid' },
      role: { type: String },
      actorUserId: { type: String, nullable: true },
      generationRunId: { type: String, nullable: true },
      modelCallId: { type: String, nullable: true },
      content: { type: 'simple-json' },
      conversationId: { type: String },
      createdAt: { type: Date },
      persistedAt: { type: Date, nullable: true },
    },
  });
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
  try {
    const repository = db.getRepository(MessageEntity);
    const adapter = new MessagesRepositoryAdapter(repository, { info() {} } as never);
    const conversationId = randomUUID() as never;
    const actorUserId = randomUUID() as never;
    const result = { text: 'A grounded answer', streamParts: [], finishReason: 'stop' } as never;
    const withoutJournal = randomUUID();
    const first = await adapter.createAssistantConversationMessage(conversationId, result, actorUserId, withoutJournal);
    expect((await repository.findOneByOrFail({ id: first.id })).generationRunId).toBe(withoutJournal);
    const withJournal = randomUUID();
    const second = await adapter.createAssistantConversationMessage(conversationId, result, actorUserId, withJournal);
    await adapter.updateMessage(second.id, { generationRunId: withJournal, modelCallId: randomUUID() } as never);
    const persisted = await repository.findOneByOrFail({ id: second.id });
    expect(persisted.generationRunId).toBe(withJournal);
    expect(persisted.modelCallId).toBeDefined();
    expect((await repository.find()).map((message) => message.generationRunId).sort()).toEqual([withoutJournal, withJournal].sort());
  } finally {
    await db.destroy();
  }
});
