import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { ConversationsService } from '@/server/modules/conversations/domain/services/conversations.service';

let app: any;
let service: ConversationsService;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.conversations]));
  service = app.get(ConversationsService);
});

afterAll(async () => {
  await app.close();
});

describe('Conversations E2E', () => {
  it('creates and queries conversations through full DI', async () => {
    const created = await service.createConversation();
    expect(created.id).toBeDefined();

    const all = await service.queryConversations();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries by id', async () => {
    const created = await service.createConversation();
    const found = await service.queryConversationById(created.id);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(created.id);
  });
});
