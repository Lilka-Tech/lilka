import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConversationTools } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let dataSource: DataSource;
const registered = new Map<string, ToolDefinition>();

beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages]));
  dataSource = app.get(DataSource);
  const registry = { register: (name: string, definition: ToolDefinition) => registered.set(name, definition) };
  new ConversationTools(registry as any, dataSource.getRepository(ConversationEntity), dataSource.getRepository(MessageEntity)).registerAll();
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

    const search = registered.get('search_conversations')!;
    const result = (await search.execute!({ projectId: otherProjectId, __activeProjectId: projectId, terms: ['conciliacao', 'bancaira'], mode: 'and' })) as any;
    expect(result.conversations).toHaveLength(1);
    expect(result.conversations[0].id).toBe(visible.id);
    expect(result.conversations[0].matchedTerms).toEqual(['conciliacao', 'bancaira']);

    const excluded = (await search.execute!({ projectId, __activeProjectId: projectId, query: 'segredo' })) as any;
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

    const read = registered.get('read_conversation_messages')!;
    const page = (await read.execute!({ conversationId: conversation.id, projectId, __activeProjectId: projectId, limit: 2 })) as any;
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
    const result = (await registered.get('search_conversations')!.execute!({ projectId, __activeProjectId: projectId, query: 'ARCHIVE_NEEDLE_139' })) as any;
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
    const read = registered.get('read_conversation_messages')!.execute!;
    const args = { conversationId: conversation.id, projectId, __activeProjectId: projectId };
    const first = (await read(args)) as any;
    expect(first.messages[0].nextContentOffset).toBe(4000);
    const second = (await read({ ...args, messageId: message.id, contentOffset: first.messages[0].nextContentOffset })) as any;
    expect(second.messages[0].nextContentOffset).toBe(8000);
    const last = (await read({ ...args, messageId: message.id, contentOffset: second.messages[0].nextContentOffset })) as any;
    expect(last.messages[0].nextContentOffset).toBeNull();
    expect(first.messages[0].content + second.messages[0].content + last.messages[0].content).toBe(content);
    await expect(read({ ...args, __activeProjectId: '22222222-2222-4222-8222-222222222222', messageId: message.id, contentOffset: 4000 })).rejects.toThrow(
      'not accessible',
    );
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
    const read = registered.get('read_conversation_messages')!.execute!;
    const args = { conversationId: conversation.id, __activeProjectId: projectId, direction: 'oldest', limit: 100 };
    const first = (await read(args)) as any;
    const second = (await read({ ...args, cursor: first.nextCursor })) as any;
    expect(first.total).toBe(151);
    expect(second.nextCursor).toBeNull();
    expect([...first.messages, ...second.messages].map((m: any) => m.id)).toEqual(visible.map((m) => m.id).sort());
    for (const message of [hidden, superseded]) expect(((await read({ ...args, messageId: message.id })) as any).messages).toHaveLength(0);
    await expect(read({ ...args, contentOffset: 4000 })).rejects.toThrow('requires messageId');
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
    const search = registered.get('search_conversations')!.execute!;
    const args = { __activeProjectId: projectId, query: 'ranked marker', limit: 50 };
    const first = (await search(args)) as any;
    const second = (await search({ ...args, offset: 50 })) as any;
    expect(first.total).toBe(55);
    expect([...first.conversations, ...second.conversations].map((c: any) => c.id)).toEqual(rows.map((c) => c.id).sort());
    expect(second.hasMore).toBe(false);
    expect(((await search({ ...args, includeArchived: true })) as any).total).toBe(56);
    await conversations.delete(archived.id);
    expect(((await search({ ...args, includeArchived: true })) as any).total).toBe(55);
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
    const search = registered.get('search_conversations')!.execute!;
    const samples: number[] = [];
    for (const query of [
      { query: 'conciliacao' },
      { terms: ['conciliacao', 'bancaira'], mode: 'and' },
      { query: 'conciliacao|absentword' },
      { terms: ['conciliacao', 'bancaria'], mode: 'or' },
    ]) {
      const start = performance.now();
      const result = (await search({ ...query, __activeProjectId: projectId })) as any;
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
