import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationTransitionService } from '@/server/lilka/conversations/domain/services/conversation-transition.service';
import { DeleteConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { UpdateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/update-conversation.use-case';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SubmitA2uiActionUseCase } from '@/server/lilka/messages/domain/use-cases/submit-a2ui-action.use-case';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { ConversationAdapter } from '@/server/lilka/messages/outbound/adapters/conversation.adapter';

const logger = { info() {}, debug() {}, warn() {}, error() {} };
const id = '10000000-0000-4000-8000-000000000001';
function columns(target: any) {
  return Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === target)
      .map((column) => [
        column.propertyName,
        {
          ...column.options,
          ...(column.mode === 'createDate' ? { createDate: true } : {}),
          ...(column.mode === 'updateDate' ? { updateDate: true } : {}),
        },
      ]),
  );
}
test('D05 1000x16KiB history is not selected by actual Router guards, touch or title; full updates and transition anchors retain messages', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `conversation-hotpaths-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const conversationSchema = new EntitySchema({
    name: 'ConversationEntity',
    target: ConversationEntity,
    tableName: 'conversation_entity',
    columns: columns(ConversationEntity) as any,
    relations: {
      messages: {
        type: 'one-to-many',
        target: 'MessageEntity',
        inverseSide: 'conversation',
      },
    },
  });
  const messageSchema = new EntitySchema({
    name: 'MessageEntity',
    target: MessageEntity,
    tableName: 'message_entity',
    columns: columns(MessageEntity) as any,
    relations: {
      conversation: {
        type: 'many-to-one',
        target: 'ConversationEntity',
        joinColumn: { name: 'conversationId' },
        onDelete: 'SET NULL',
      },
    },
  });
  const queries: string[] = [];
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(root, 'history.db'),
    entities: [conversationSchema, messageSchema],
    synchronize: true,
    logging: ['query'],
    logger: {
      logQuery(query: string) {
        queries.push(query);
      },
      logQueryError() {},
      logQuerySlow() {},
      logSchemaBuild() {},
      logMigration() {},
      log() {},
    },
  }).initialize();
  try {
    const repo = db.getRepository(ConversationEntity),
      adapter = new ConversationRepositoryAdapter(repo, logger as any);
    await repo.save({
      id,
      title: 'Fixture',
      kind: 'agent',
      surface: 'chat',
      targetId: '20000000-0000-4000-8000-000000000001',
      targetName: 'Old agent',
      projectId: '30000000-0000-4000-8000-000000000001',
    } as any);
    const giant = 'x'.repeat(16 * 1024);
    for (let n = 0; n < 1000; n++)
      await db.query('INSERT INTO message_entity(id,conversationId,role,content,createdAt) VALUES(?,?,?,?,?)', [
        `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        id,
        'user',
        JSON.stringify([{ type: 'text', text: giant }]),
        new Date(1700000000000 + n).toISOString(),
      ]);
    const transitions = new ConversationTransitionService();
    const query = new QueryConversationByIdUseCase(
      logger as any,
      adapter,
      { ensureLinkedTask: async (c: any) => c } as any,
      {
        presentationPage: async () => ({ checkpoints: [], nextVersion: null }),
      } as any,
      transitions,
    );
    const update = new UpdateConversationUseCase(logger as any, adapter, { assertTarget: async () => {} } as any, transitions, query);
    const conversationPort = new ConversationAdapter(logger as any, {} as any, query, update, adapter);
    const noMessageSelect = () => expect(queries.filter((sql) => /^SELECT/i.test(sql) && /message_entity/i.test(sql))).toHaveLength(0);
    queries.length = 0;
    await conversationPort.touch(id);
    await conversationPort.updateTitle(id, 'Retitled');
    noMessageSelect();
    const router = new MessageRouter(
      logger as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        queryAgentById: async () => ({
          id: '20000000-0000-4000-8000-000000000001',
          executionSequence: [],
        }),
      } as any,
      {
        compactNowResult: async () => ({ status: 'no_op', checkpoint: null }),
      } as any,
      {} as any,
      adapter,
      {} as any,
    );
    (router as any).queryExecutorReadiness = async () => ({
      status: 'unavailable',
    });
    await expect(
      router.startConversationGeneration({
        conversationId: id,
        agentId: '20000000-0000-4000-8000-000000000001',
        userPrompt: 'fixture',
      } as any),
    ).rejects.toThrow();
    await router.compactConversationContextNow({ conversationId: id } as any);
    noMessageSelect();
    queries.length = 0;
    const a2ui = new SubmitA2uiActionUseCase(
      adapter,
      { queryAgentById: async () => ({}) } as any,
      {
        resolve: async (_agent: string, project: string) => {
          expect(project).toBe('30000000-0000-4000-8000-000000000001');
          return {};
        },
      } as any,
      { authorize: () => ({ ok: true, action: { kind: 'ack', note: 'fixture' } }) } as any,
    );
    expect(
      await a2ui.execute({ conversationId: id, agentId: '20000000-0000-4000-8000-000000000001', surfaceId: 'private', payload: { surfaceId: 'private' } }),
    ).toMatchObject({ status: 'ok', outcome: 'ack' });
    noMessageSelect();
    const full = await adapter.updateConversation(id, {
      title: 'Default full',
    });
    expect(full.messages).toHaveLength(1000);
    const metadata = await adapter.updateConversation(id, { title: 'Metadata' }, { includeMessages: false });
    expect(metadata.messages).toBeUndefined();
    queries.length = 0;
    await update.execute({
      id,
      appendTransition: { kind: 'model-switch', from: 'before', to: 'after' },
    } as any);
    const anchorReads = queries.filter((sql) => /^SELECT/i.test(sql) && /message_entity/i.test(sql));
    expect(anchorReads).toHaveLength(1);
    expect(anchorReads[0]).toMatch(/^SELECT id FROM message_entity/i);
    const anchored = await adapter.findConversationMetadataById(id);
    expect(transitions.list(anchored).at(-1)?.afterMessageId).toBe('40000000-0000-4000-8000-000000000999');
    await db.query("UPDATE conversation_entity SET kind='goal',surface='legacy' WHERE id=?", [id]);
    const normalized = await adapter.findConversationMetadataById(id);
    expect(normalized.kind).toBe('agent');
    expect(normalized.surface).toBe('chat');
    queries.length = 0;
    const explicit = '40000000-0000-4000-8000-000000000005';
    await update.execute({ id, appendTransition: { kind: 'model-change', from: 'a', to: 'b', afterMessageId: explicit } } as any);
    noMessageSelect();
    expect(transitions.list(await adapter.findConversationMetadataById(id)).at(-1)?.afterMessageId).toBe(explicit);
    const defaultId = '60000000-0000-4000-8000-000000000001';
    await repo.save({ id: defaultId, title: 'Default full delete', kind: 'agent', surface: 'chat' } as any);
    await db.query('INSERT INTO message_entity(id,conversationId,role,content,createdAt) VALUES(?,?,?,?,?)', [
      '70000000-0000-4000-8000-000000000001',
      defaultId,
      'user',
      JSON.stringify('preserved default'),
      '2026-10-21 00:00:00',
    ]);
    expect((await adapter.deleteConversation(defaultId)).messages).toHaveLength(1);
    const lifecycle: string[] = [];
    const remove = new DeleteConversationUseCase(
      logger as any,
      adapter,
      { cleanupOwnedSelection: async () => [] } as any,
      {
        get: (token: { name: string }) =>
          token.name === 'ScopedLifecycleSink'
            ? {
                emit: async (event: { phase: string }) => {
                  lifecycle.push(event.phase);
                },
              }
            : token.name === 'ConversationGenerationRunService'
              ? { queryActiveByConversationId: async () => null }
              : { releaseForConversation: async () => {} },
      } as any,
    );
    queries.length = 0;
    const deleted = await remove.execute(id);
    expect(deleted.id).toBe(id);
    expect(deleted.messages ?? []).toEqual([]);
    expect(lifecycle).toEqual(['before', 'after']);
    noMessageSelect();
    expect(await repo.countBy({ id })).toBe(0);
  } finally {
    await db.destroy();
  }
});
