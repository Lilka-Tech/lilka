import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { createTestApp, modules } from '../setup';

let app: any;
let messageRouter: MessageRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages, modules.tasks, modules.agents, modules.providers, modules.models, modules.tools, modules.triggers]));
  messageRouter = app.get(MessageRouter);
});

afterAll(async () => {
  await app.close();
});

describe('MessageRouter integration', () => {
  it('exposes conversation stream and message revision entry points', async () => {
    expect(typeof messageRouter.startConversationGeneration).toBe('function');
    expect(typeof messageRouter.updateMessage).toBe('function');
  });
});
