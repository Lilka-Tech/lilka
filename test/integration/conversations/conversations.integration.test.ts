import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { ConversationsService } from '@/server/modules/conversations/domain/services/conversations.service';

let app: any;
let service: ConversationsService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.conversations]));
  service = app.get(ConversationsService);
});

afterAll(async () => {
  await app.close();
});

describe('ConversationsService integration', () => {
  it('creates and queries conversations', async () => {
    const created = await service.createConversation();
    expect(created.id).toBeDefined();

    const all = await service.queryConversations();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries conversation by id', async () => {
    const created = await service.createConversation();
    const found = await service.queryConversationById(created.id);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(created.id);
  });

  it('returns null for non-existent id', async () => {
    const found = await service.queryConversationById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });
});
