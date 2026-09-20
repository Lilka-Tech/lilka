import { describe, expect, it, setSystemTime } from 'bun:test';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessagesRepositoryAdapter conversation context persistence', () => {
  it('persists millisecond creation timestamps instead of relying on SQLite second precision', async () => {
    const rows: any[] = [];
    const repository = {
      save: async (data: any) => {
        const row = { id: String(rows.length), ...data };
        rows.push(row);
        return row;
      },
      update: async () => ({ affected: 1 }),
    };
    const adapter = new MessagesRepositoryAdapter(repository as any, createPinoLoggerMock() as any);
    const id = '00000000-0000-0000-0000-000000000001' as any;
    const generation = { text: 'answer', streamParts: [], finishReason: 'stop' } as any;
    try {
      setSystemTime(new Date('2026-09-19T12:00:00.123Z'));
      await adapter.createUserConversationMessage(id, [{ type: 'text', text: 'question' }]);
      setSystemTime(new Date('2026-09-19T12:00:00.124Z'));
      await adapter.createAssistantConversationMessage(id, generation);
      setSystemTime(new Date('2026-09-19T12:00:00.125Z'));
      await adapter.createUserTaskMessage(id, null, [{ type: 'text', text: 'task' }]);
      setSystemTime(new Date('2026-09-19T12:00:00.126Z'));
      await adapter.createAssistantTaskMessage(id, null, generation);
      expect(rows.map((row) => row.createdAt?.getUTCMilliseconds())).toEqual([123, 124, 125, 126]);
    } finally {
      setSystemTime();
    }
  });

  it('keeps excluded messages in the full chat history while removing them from future model context', async () => {
    const rows: any[] = [];
    const repository = {
      save: async (data: any) => {
        const row = { id: `message-${rows.length + 1}`, contextExcluded: false, createdAt: new Date(rows.length), ...data };
        rows.push(row);
        return row;
      },
      update: async (criteria: any, data: any) => {
        const ids: string[] = criteria.id?._value ?? criteria.id?.value ?? (typeof criteria.id === 'string' ? [criteria.id] : []);
        for (const row of rows) {
          if (ids.includes(row.id)) Object.assign(row, data);
        }
        return { affected: ids.length };
      },
      find: async (options: any) => {
        const { conversationId, contextExcluded } = options.where;
        return rows
          .filter((row) => row.conversationId === conversationId && (contextExcluded === undefined || row.contextExcluded === contextExcluded))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      },
    };
    const adapter = new MessagesRepositoryAdapter(repository as any, createPinoLoggerMock() as any);
    const conversationId = '00000000-0000-0000-0000-000000000001' as any;

    const old = await adapter.createUserConversationMessage(conversationId, [{ type: 'text', text: 'old' }]);
    const recent = await adapter.createAssistantConversationMessage(conversationId, {
      text: 'recent',
      streamParts: [],
      usage: undefined,
      finishReason: 'stop',
      providerMetadata: undefined,
    } as any);
    await adapter.markMessagesExcludedFromContext([old.id], AgentContextStrategy.SLIDING_WINDOW);

    const completeHistory = await adapter.findHistoryByConversationId(conversationId);
    const modelContextHistory = await adapter.findContextHistoryByConversationId(conversationId);

    expect(completeHistory.map((message) => message.id)).toEqual([old.id, recent.id]);
    expect(modelContextHistory.map((message) => message.id)).toEqual([recent.id]);
    expect(completeHistory[0]).toMatchObject({
      role: MessageRole.USER,
      conversationId,
      contextExcluded: true,
      contextExclusionReason: AgentContextStrategy.SLIDING_WINDOW,
    });
    expect(completeHistory[1]).toMatchObject({ role: MessageRole.ASSISTANT, conversationId, contextExcluded: false });
  });

  it('persists a never-null author id and frozen author name on user messages', async () => {
    const rows: any[] = [];
    const repository = {
      save: async (data: any) => {
        const row = { id: `message-${rows.length + 1}`, contextExcluded: false, createdAt: new Date(rows.length), ...data };
        rows.push(row);
        return row;
      },
      update: async () => ({ affected: 1 }),
      find: async () => rows,
    };
    const adapter = new MessagesRepositoryAdapter(repository as any, createPinoLoggerMock() as any);
    const conversationId = '00000000-0000-0000-0000-000000000001' as any;
    const localAuthorId = '11111111-1111-4111-8111-111111111111' as any;

    const created = await adapter.createUserConversationMessage(conversationId, [{ type: 'text', text: 'hi' }], localAuthorId, undefined, 'Local user');

    expect(created).toMatchObject({ role: MessageRole.USER, actorUserId: localAuthorId, authorName: 'Local user' });
    expect(rows[0].actorUserId).toBe(localAuthorId);
    expect(rows[0].authorName).toBe('Local user');
  });

  it('persists author id and frozen author name on user task messages', async () => {
    const rows: any[] = [];
    const repository = {
      save: async (data: any) => {
        const row = { id: `message-${rows.length + 1}`, contextExcluded: false, createdAt: new Date(rows.length), ...data };
        rows.push(row);
        return row;
      },
      update: async () => ({ affected: 1 }),
      find: async () => rows,
    };
    const adapter = new MessagesRepositoryAdapter(repository as any, createPinoLoggerMock() as any);
    const taskId = '00000000-0000-0000-0000-0000000000aa' as any;
    const accountId = '22222222-2222-4222-8222-222222222222' as any;

    const created = await adapter.createUserTaskMessage(taskId, null, [{ type: 'text', text: 'do it' }], accountId, 'Ada Lovelace');

    expect(created).toMatchObject({ role: MessageRole.USER, actorUserId: accountId, authorName: 'Ada Lovelace', taskId });
    expect(rows[0].authorName).toBe('Ada Lovelace');
  });
});
