import { describe, expect, it } from 'bun:test';
import { ToolHookLifecycleService, type ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';

const lifecycle = new ToolHookLifecycleService();
const run = async (overrides: Partial<Parameters<ToolHookLifecycleService['execute']>[0]> = {}) => {
  const events: ToolLifecycleEvent[] = [];
  const input = {
    toolName: 'bash',
    toolCallId: 'call-1',
    authorize: async () => {},
    execute: async () => ({ ok: true }),
    emit: (event: ToolLifecycleEvent) => events.push(event),
    ...overrides,
  };
  const result = await lifecycle.execute(input);
  return { result, events };
};

describe('common Tool hook lifecycle', () => {
  it('emits exactly one before and after phase for success', async () => {
    const { events } = await run();
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'after']);
  });
  it('returns the Tool result unchanged', async () => {
    const { result } = await run({ execute: async () => ({ value: 42 }) });
    expect(result).toEqual({ value: 42 });
  });
  it('uses one caller-provided correlation id for every phase', async () => {
    const { events } = await run({ toolCallId: 'existing-call' });
    expect(events.map(({ toolCallId }) => toolCallId)).toEqual(['existing-call', 'existing-call']);
  });
  it('authorizes after before and before the Tool side effect', async () => {
    const order: string[] = [];
    await run({
      emit: (value: unknown) => order.push((value as ToolLifecycleEvent).phase),
      authorize: () => order.push('authorize'),
      execute: () => order.push('execute'),
    });
    expect(order).toEqual(['before', 'authorize', 'execute', 'after']);
  });
  it('emits error once when authorization denies and never executes', async () => {
    let executed = false;
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        toolCallId: 'denied',
        emit: (value) => events.push(value),
        authorize: () => {
          throw new Error('TOOL_PERMISSION_DENIED');
        },
        execute: () => {
          executed = true;
        },
      }),
    ).rejects.toThrow('TOOL_PERMISSION_DENIED');
    expect({ executed, phases: events.map(({ phase }) => phase), error: events.at(-1)?.errorCode }).toEqual({
      executed: false,
      phases: ['before', 'error'],
      error: 'TOOL_PERMISSION_DENIED',
    });
  });
  it('emits error once when Tool execution fails', async () => {
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        emit: (value) => events.push(value),
        authorize: () => {},
        execute: () => {
          throw new Error('TOOL_RUNTIME_FAILED');
        },
      }),
    ).rejects.toThrow('TOOL_RUNTIME_FAILED');
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'error']);
  });
  it('emits cancel without authorization or side effects when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort('user cancelled');
    const calls: string[] = [];
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        signal: controller.signal,
        emit: (value) => events.push(value),
        authorize: () => calls.push('authorize'),
        execute: () => calls.push('execute'),
      }),
    ).rejects.toThrow('Tool call cancelled');
    expect({ calls, phases: events.map(({ phase }) => phase), status: events.at(-1)?.status }).toEqual({
      calls: [],
      phases: ['before', 'cancel'],
      status: 'cancelled',
    });
  });
  it('emits cancel after an in-flight Tool abort and never emits after', async () => {
    const controller = new AbortController();
    const events: ToolLifecycleEvent[] = [];
    await expect(
      lifecycle.execute({
        toolName: 'bash',
        signal: controller.signal,
        emit: (value) => events.push(value),
        authorize: () => {},
        execute: () => {
          controller.abort();
          throw new DOMException('aborted', 'AbortError');
        },
      }),
    ).rejects.toThrow('aborted');
    expect(events.map(({ phase }) => phase)).toEqual(['before', 'cancel']);
  });
});
