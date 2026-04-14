import { describe, expect, it } from 'bun:test';
import { TaskProgressChunkMapper } from '@/server/lilka/tasks/outbound/mappers/task-progress-chunk.mapper';

function createMapper() {
  return new TaskProgressChunkMapper();
}

describe('TaskProgressChunkMapper', () => {
  const taskId = 'task-1';

  it('maps text-delta chunks', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'text-delta', text: 'hello' })).toEqual({
      taskId,
      type: 'text-delta',
      text: 'hello',
    });
  });

  it('maps text-delta with textDelta field', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'text-delta', textDelta: 'via-textDelta' })).toEqual({
      taskId,
      type: 'text-delta',
      text: 'via-textDelta',
    });
  });

  it('maps text-delta with delta field', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'text-delta', delta: 'via-delta' })).toEqual({
      taskId,
      type: 'text-delta',
      text: 'via-delta',
    });
  });

  it('maps text-delta with no text fields to empty string', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'text-delta' })).toEqual({
      taskId,
      type: 'text-delta',
      text: '',
    });
  });

  it('maps reasoning-delta chunks', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'reasoning-delta', text: 'thinking' })).toEqual({
      taskId,
      type: 'reasoning',
      text: 'thinking',
    });
  });

  it('maps reasoning-delta with textDelta field', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'reasoning-delta', textDelta: 'pondering' })).toEqual({
      taskId,
      type: 'reasoning',
      text: 'pondering',
    });
  });

  it('maps tool-call chunks', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'tool-call',
        toolName: 'read_file',
        args: { path: 'a' },
      }),
    ).toEqual({
      taskId,
      type: 'tool-call',
      toolName: 'read_file',
      args: { path: 'a' },
    });
  });

  it('maps tool-call with input field (fallback for args)', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'tool-call',
        toolName: 'search',
        input: { q: 'test' },
      }),
    ).toEqual({
      taskId,
      type: 'tool-call',
      toolName: 'search',
      args: { q: 'test' },
    });
  });

  it('maps tool-call with both args and input (args takes priority)', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, {
        type: 'tool-call',
        toolName: 'search',
        args: { q: 'from-args' },
        input: { q: 'from-input' },
      }),
    ).toEqual({
      taskId,
      type: 'tool-call',
      toolName: 'search',
      args: { q: 'from-args' },
    });
  });

  it('maps tool-result chunks', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, { type: 'tool-result', toolName: 'read_file', result: 'ok' }),
    ).toEqual({
      taskId,
      type: 'tool-result',
      toolName: 'read_file',
      result: 'ok',
    });
  });

  it('maps error chunks with error field', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'error', error: 'boom' })).toEqual({
      taskId,
      type: 'error',
      text: 'boom',
    });
  });

  it('maps error chunks with errorText field', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'error', errorText: 'detailed error' })).toEqual({
      taskId,
      type: 'error',
      text: 'detailed error',
    });
  });

  it('maps error chunks with both fields (errorText takes priority via ??)', () => {
    const mapper = createMapper();
    expect(
      mapper.mapChunk(taskId, { type: 'error', errorText: 'specific', error: 'generic' }),
    ).toEqual({
      taskId,
      type: 'error',
      text: 'specific',
    });
  });

  it('maps error with no error fields to empty string', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'error' })).toEqual({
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
    expect(mapper.mapChunk(taskId, { type: 'reasoning-start' })).toBeNull();
  });

  it('returns null for reasoning-end events', () => {
    const mapper = createMapper();
    expect(mapper.mapChunk(taskId, { type: 'reasoning-end' })).toBeNull();
  });
});
