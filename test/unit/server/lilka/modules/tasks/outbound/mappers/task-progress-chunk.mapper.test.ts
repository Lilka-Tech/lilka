import { describe, expect, it } from 'bun:test';
import { TaskProgressChunkMapper, type TaskStreamChunk } from '@/server/lilka/tasks/outbound/mappers/task-progress-chunk.mapper';

function createMapper() {
  return new TaskProgressChunkMapper();
}

describe('TaskProgressChunkMapper', () => {
  const taskId = 'task-1';

  it('maps text-delta chunks', () => {
    const mapper = createMapper();
    const chunk = { type: 'text-delta', id: '1', text: 'hello' } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'text-delta',
      text: 'hello',
    });
  });

  it('maps text-delta chunks using textDelta fallback', () => {
    const mapper = createMapper();
    const chunk = { type: 'text-delta', id: '1', textDelta: 'hello' } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'text-delta',
      text: 'hello',
    });
  });

  it('maps reasoning-delta chunks', () => {
    const mapper = createMapper();
    const chunk = {
      type: 'reasoning-delta',
      id: '1',
      text: 'thinking',
    } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'reasoning',
      text: 'thinking',
    });
  });

  it('maps tool-call chunks (SDK v6 uses input, not args)', () => {
    const mapper = createMapper();
    const chunk = {
      type: 'tool-call',
      toolCallId: 'tc-1',
      toolName: 'read_file',
      input: { path: 'a' },
      dynamic: true,
    } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'tool-call',
      toolName: 'read_file',
      args: { path: 'a' },
    });
  });

  it('maps tool-result chunks (SDK v6 uses output, not result)', () => {
    const mapper = createMapper();
    const chunk = {
      type: 'tool-result',
      toolCallId: 'tc-1',
      toolName: 'read_file',
      input: { path: 'a' },
      output: 'ok',
      dynamic: true,
    } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'tool-result',
      toolName: 'read_file',
      result: 'ok',
    });
  });

  it('maps error chunks', () => {
    const mapper = createMapper();
    const chunk = { type: 'error', error: 'boom' } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'error',
      text: 'boom',
    });
  });

  it('maps error chunks with no error field to empty string', () => {
    const mapper = createMapper();
    const chunk = { type: 'error', error: undefined } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toEqual({
      taskId,
      type: 'error',
      text: '',
    });
  });

  it('returns null for subagent-start events', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'subagent-start',
        subagentId: 'sub-1',
        depth: 0,
        role: 'Researcher',
      }),
    ).toBeNull();
  });

  it('returns null for subagent-text-delta events', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'subagent-text-delta',
        subagentId: 'sub-1',
        depth: 0,
        text: 'working',
      }),
    ).toBeNull();
  });

  it('returns null for subagent-done events', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'subagent-done',
        subagentId: 'sub-1',
        depth: 0,
        result: 'done',
      }),
    ).toBeNull();
  });

  it('returns null for reasoning-start events', () => {
    const mapper = createMapper();
    const chunk = { type: 'reasoning-start', id: '1' } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toBeNull();
  });

  it('returns null for reasoning-end events', () => {
    const mapper = createMapper();
    const chunk = { type: 'reasoning-end', id: '1' } as unknown as TaskStreamChunk;
    expect(mapper.mapChunk(taskId, chunk)).toBeNull();
  });
});
