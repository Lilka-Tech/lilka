import { describe, expect, it } from 'bun:test';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';

describe('TaskExecutionEventMapper', () => {
  const mapper = new TaskExecutionEventMapper();

  it('maps message chunks to task-owned live events with legacy-compatible fields', () => {
    expect(mapper.fromMessageChunk('task-1', 'step-1', { type: 'text-delta', text: 'hello' })).toMatchObject({
      source: 'message',
      kind: 'step.message.delta',
      type: 'text-delta',
      taskId: 'task-1',
      stepId: 'step-1',
      text: 'hello',
      textDelta: 'hello',
      delta: 'hello',
    });
    expect(mapper.fromMessageChunk('task-1', 'step-1', { type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } })).toMatchObject({
      kind: 'step.tool.call',
      type: 'tool-call',
      args: { path: 'a.ts' },
      input: { path: 'a.ts' },
    });
    expect(mapper.fromMessageChunk('task-1', 'step-1', { type: 'tool-result', toolName: 'read_file', output: 'ok' })).toMatchObject({
      kind: 'step.tool.result',
      type: 'tool-result',
      result: 'ok',
      output: 'ok',
    });
  });

  it('does not map assistant finish chunks to task terminal events', () => {
    expect(mapper.fromMessageChunk('task-1', 'step-1', { type: 'finish', finishReason: 'stop' })).toBeNull();
  });
});
