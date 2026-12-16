import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { DotAgentsConversationCapabilityService } from '@/server/lilka/tools/application/services/dotagents-conversation-capability.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let dataSource: DataSource;
let conversationsCapability: {
  search: (input: Record<string, unknown>, projectId: string | null) => Promise<any>;
  readMessages: (input: Record<string, unknown>, projectId: string | null) => Promise<any>;
};

beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages]));
  dataSource = app.get(DataSource);
  conversationsCapability = new DotAgentsConversationCapabilityService(
    dataSource.getRepository(ConversationEntity),
    dataSource.getRepository(MessageEntity),
  ).build() as typeof conversationsCapability;
});

afterAll(async () => app.close());

describe('Conversation history tools with SQLite', () => {
  it('searches fuzzy visible content only inside the authoritative active project', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const messages = dataSource.getRepository(MessageEntity);
    const projectId = '11111111-1111-4111-8111-111111111111';
    const otherProjectId = '22222222-2222-4222-8222-222222222222';
    const visible = await conversations.save(
      conversations.create({ title: 'Revisão de pagamentos', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    );
    const outside = await conversations.save(
      conversations.create({ title: 'Pagamento secreto', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: otherProjectId }),
    );
    await messages.save([
      messages.create({ role: MessageRole.USER, content: 'Conferir conciliação bancária', conversationId: visible.id, contextExcluded: false }),
      messages.create({ role: MessageRole.USER, content: 'pagamento vazado', conversationId: outside.id, contextExcluded: false }),
      messages.create({ role: MessageRole.USER, content: 'segredo excluído', conversationId: visible.id, contextExcluded: true }),
    ]);

    const result = await conversationsCapability.search({ projectId: otherProjectId, terms: ['conciliacao', 'bancaira'], mode: 'and' }, projectId);
    expect(result.conversations).toHaveLength(1);
    expect(result.conversations[0].id).toBe(visible.id);
    expect(result.conversations[0].matchedTerms).toEqual(['conciliacao', 'bancaira']);

    const excluded = await conversationsCapability.search({ projectId, query: 'segredo' }, projectId);
    expect(excluded.conversations).toHaveLength(0);
  });

  it('reads the newest page chronologically and exposes a stable cursor', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const messages = dataSource.getRepository(MessageEntity);
    const projectId = '33333333-3333-4333-8333-333333333333';
    const conversation = await conversations.save(
      conversations.create({ title: 'Longa', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    );
    for (let index = 0; index < 5; index += 1) {
      await messages.save(
        messages.create({
          role: MessageRole.USER,
          content: `mensagem-${index}`,
          conversationId: conversation.id,
          contextExcluded: false,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        }),
      );
    }

    const page = await conversationsCapability.readMessages({ conversationId: conversation.id, projectId, limit: 2 }, projectId);
    expect(page.messages.map((message: any) => message.content)).toEqual(['mensagem-3', 'mensagem-4']);
    expect(page.total).toBe(5);
    expect(page.nextCursor).toBe(2);
    expect(page.hasMore).toBe(true);
  });
  it('finds matching history older than the newest 500 conversations', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const projectId = '44444444-4444-4444-8444-444444444444';
    const rows = Array.from({ length: 502 }, (_, index) =>
      conversations.create({
        title: index === 0 ? 'ARCHIVE_NEEDLE_139' : `Routine ${index}`,
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId,
        updatedAt: new Date(Date.UTC(2025, 0, 1, 0, 0, index)),
      }),
    );
    await conversations.save(rows, { chunk: 100 });
    const result = await conversationsCapability.search({ projectId, query: 'ARCHIVE_NEEDLE_139' }, projectId);
    expect(result.conversations.map((c: any) => c.id)).toEqual([rows[0].id]);
  });

  it('continues a truncated message without losing text or crossing conversation scope', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const messages = dataSource.getRepository(MessageEntity);
    const projectId = '55555555-5555-4555-8555-555555555555';
    const conversation = await conversations.save(
      conversations.create({ title: 'Long content', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    );
    const content = 'a'.repeat(4000) + 'b'.repeat(4000) + 'EXCLUSIVE_END_139';
    const message = await messages.save(messages.create({ role: MessageRole.USER, content, conversationId: conversation.id, contextExcluded: false }));
    const args = { conversationId: conversation.id, projectId };
    const first = await conversationsCapability.readMessages(args, projectId);
    expect(first.messages[0].nextContentOffset).toBe(4000);
    const second = await conversationsCapability.readMessages(
      { ...args, messageId: message.id, contentOffset: first.messages[0].nextContentOffset },
      projectId,
    );
    expect(second.messages[0].nextContentOffset).toBe(8000);
    const last = await conversationsCapability.readMessages({ ...args, messageId: message.id, contentOffset: second.messages[0].nextContentOffset }, projectId);
    expect(last.messages[0].nextContentOffset).toBeNull();
    expect(first.messages[0].content + second.messages[0].content + last.messages[0].content).toBe(content);
    await expect(
      conversationsCapability.readMessages({ ...args, messageId: message.id, contentOffset: 4000 }, '22222222-2222-4222-8222-222222222222'),
    ).rejects.toThrow('not accessible');
  });

  it('pages more than 100 messages deterministically and excludes hidden revisions', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const messages = dataSource.getRepository(MessageEntity);
    const projectId = '66666666-6666-4666-8666-666666666666';
    const conversation = await conversations.save(
      conversations.create({ title: 'Pagination', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    );
    const visible = Array.from({ length: 151 }, (_, index) =>
      messages.create({
        role: MessageRole.USER,
        content: `page-${index}`,
        conversationId: conversation.id,
        contextExcluded: false,
        createdAt: new Date('2026-01-01'),
      }),
    );
    await messages.save(visible);
    const hidden = await messages.save(
      messages.create({ role: MessageRole.USER, content: 'hidden-exclusive', conversationId: conversation.id, contextExcluded: true }),
    );
    const superseded = await messages.save(
      messages.create({ role: MessageRole.USER, content: 'old-exclusive', conversationId: conversation.id, contextExcluded: false, supersededAt: new Date() }),
    );
    const args = { conversationId: conversation.id, direction: 'oldest', limit: 100 };
    const first = await conversationsCapability.readMessages(args, projectId);
    const second = await conversationsCapability.readMessages({ ...args, cursor: first.nextCursor }, projectId);
    expect(first.total).toBe(151);
    expect(second.nextCursor).toBeNull();
    expect([...first.messages, ...second.messages].map((m: any) => m.id)).toEqual(visible.map((m) => m.id).sort());
    for (const message of [hidden, superseded])
      expect((await conversationsCapability.readMessages({ ...args, messageId: message.id }, projectId)).messages).toHaveLength(0);
    await expect(conversationsCapability.readMessages({ ...args, contentOffset: 4000 }, projectId)).rejects.toThrow('requires messageId');
  });

  it('keeps ranked conversation pages stable and respects archive and deletion policy', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const projectId = '77777777-7777-4777-8777-777777777777';
    const rows = Array.from({ length: 55 }, () =>
      conversations.create({
        title: 'ranked marker',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId,
        updatedAt: new Date('2026-01-01'),
      }),
    );
    await conversations.save(rows);
    const archived = await conversations.save(
      conversations.create({ title: 'ranked marker', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId, archived: true }),
    );
    const args = { query: 'ranked marker', limit: 50 };
    const first = await conversationsCapability.search(args, projectId);
    const second = await conversationsCapability.search({ ...args, offset: 50 }, projectId);
    expect(first.total).toBe(55);
    expect([...first.conversations, ...second.conversations].map((c: any) => c.id)).toEqual(rows.map((c) => c.id).sort());
    expect(second.hasMore).toBe(false);
    expect((await conversationsCapability.search({ ...args, includeArchived: true }, projectId)).total).toBe(56);
    await conversations.delete(archived.id);
    expect((await conversationsCapability.search({ ...args, includeArchived: true }, projectId)).total).toBe(55);
  });

  it('meets the predefined search budget on 1500 conversations and 6000 messages', async () => {
    const conversations = dataSource.getRepository(ConversationEntity);
    const messages = dataSource.getRepository(MessageEntity);
    const projectId = '88888888-8888-4888-8888-888888888888';
    const rows = Array.from({ length: 1500 }, (_, index) =>
      conversations.create({ title: `Benchmark ${index}`, kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId }),
    );
    await conversations.save(rows, { chunk: 100 });
    for (let start = 0; start < rows.length; start += 100) {
      await messages.save(
        rows.slice(start, start + 100).flatMap((conversation, index) =>
          Array.from({ length: 4 }, () =>
            messages.create({
              role: MessageRole.USER,
              content: `${'controlled routine text '.repeat(43)} ${start === 0 && index === 0 ? 'conciliacao bancaria' : 'ordinary content'}`,
              conversationId: conversation.id,
              contextExcluded: false,
            }),
          ),
        ),
        { chunk: 100 },
      );
    }
    const samples: number[] = [];
    for (const query of [
      { query: 'conciliacao' },
      { terms: ['conciliacao', 'bancaira'], mode: 'and' },
      { query: 'conciliacao|absentword' },
      { terms: ['conciliacao', 'bancaria'], mode: 'or' },
    ]) {
      const start = performance.now();
      const result = await conversationsCapability.search(query, projectId);
      samples.push(performance.now() - start);
      expect(result.total).toBe(1);
    }
    const plan = await dataSource.query(
      'EXPLAIN QUERY PLAN SELECT id FROM conversation_entity WHERE projectId = ? AND archived = 0 ORDER BY updatedAt DESC, id ASC',
      [projectId],
    );
    console.log('Conversation search benchmark', JSON.stringify({ conversations: 1500, messages: 6000, samplesMs: samples.map((ms) => Math.round(ms)), plan }));
    expect(samples[0]).toBeLessThanOrEqual(5000);
    expect(Math.max(...samples.slice(1))).toBeLessThanOrEqual(2000);
  });
});
