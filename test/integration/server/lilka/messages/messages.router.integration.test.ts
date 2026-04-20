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
  it('streams messages (basic iteration)', async () => {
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
  });
});
