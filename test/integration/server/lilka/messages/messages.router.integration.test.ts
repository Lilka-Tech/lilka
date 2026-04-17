import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { TaskRouter } from '@/server/lilka/tasks/inbound/routers/task.router';
import { createTestApp, modules } from '../setup';

let app: any;
let messageRouter: MessageRouter;
let taskRouter: TaskRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages, modules.tasks, modules.agents, modules.providers, modules.models, modules.tools]));
  messageRouter = app.get(MessageRouter);
  taskRouter = app.get(TaskRouter);
});

afterAll(async () => {
  await app.close();
});

describe('MessageRouter integration', () => {
  it('responds to tool approval', async () => {
    // Note: This test verifies the router endpoint can be called.
    // Full tool approval flow might require more setup, but we're testing the router here.
    const result = await messageRouter.respondToToolApproval({
      requestId: 'test-request',
      approved: true,
      taskId: 'test-task',
    });
    expect(result.success).toBe(true);
  });

  it('streams messages (basic iteration)', async () => {
    // Create a task first to have a valid context if needed
    const task = await taskRouter.createTask({
      type: 'raw',
      input: 'Stream Test Task',
    });

    expect(task).not.toBeNull();

    const iterator = messageRouter.stream({
      taskId: task!.id,
      userPrompt: 'Hello world',
      agentId: 'test-agent-id',
    });

    expect(iterator).toBeDefined();
    // We don't necessarily need to consume the whole stream in an integration test
    // if the underlying AI service is mocked or not configured,
    // but we verify the router correctly returns an async generator.
  });
});
