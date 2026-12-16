import { expect, it } from 'bun:test';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';

// Only the template resolver is exercised; it has no constructor dependencies.
const executor = Object.create(HookLifecycleActionExecutor.prototype) as {
  resolveHookTemplate(template: string, event: Record<string, unknown>, state: Record<string, unknown>): string;
};

it('serializes the lifecycle event as a JSON stdin value', () => {
  const resolved = executor.resolveHookTemplate(
    '{"payload":{{event.json}}}',
    {
      boundary: 'tool',
      phase: 'before',
      operationId: 'op-1',
      eventName: 'tool_calling_before',
      toolName: 'Bash',
      conversationId: 'conversation-1',
    },
    {},
  );

  expect(JSON.parse(resolved)).toEqual({
    payload: {
      hook_event_name: 'tool_calling_before',
      boundary: 'tool',
      phase: 'before',
      trigger: null,
      operation_kind: null,
      tool_name: 'Bash',
      tool_status: null,
      conversation_id: 'conversation-1',
      project_id: null,
      agent_id: null,
      task_id: null,
      run_id: 'op-1',
      prompt: null,
    },
  });
});

it('leaves templates without the JSON placeholder untouched', () => {
  expect(
    executor.resolveHookTemplate(
      'plain {{conversation.id}}',
      {
        boundary: 'turn',
        phase: 'before',
        operationId: 'op-1',
        conversationId: 'conversation-1',
      },
      {},
    ),
  ).toBe('plain conversation-1');
});
