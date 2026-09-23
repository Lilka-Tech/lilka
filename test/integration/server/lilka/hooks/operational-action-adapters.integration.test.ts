import { describe, expect, it } from 'bun:test';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime';
import { OperationalActionAdapters } from '@/server/lilka/hooks/outbound/actions';
import { HookActionConfigSchema } from '@/server/shared/hooks';

const setup = (overrides: Record<string, unknown> = {}) => {
  const calls: Array<[string, unknown]> = [];
  const adapters = new OperationalActionAdapters(
    {
      execute: async (input) => {
        calls.push(['process', input]);
        return { stdout: 'ok', exitCode: 0 };
      },
    },
    { resolve: async (id) => (id === 'missing' ? null : { argv: ['/scripts/run'] }) },
    {
      execute: async (name, input, signal) => {
        calls.push(['tool', { name, input, signal }]);
        return { ok: true };
      },
    },
    {
      execute: async (server, toolName, input, signal) => {
        calls.push(['mcp', { server, toolName, input, signal }]);
        return { ok: true };
      },
    },
    {
      assertAllowed: async (kind, reference) => {
        calls.push(['authority', { kind, reference }]);
      },
    },
  );
  Object.assign(adapters as unknown as Record<string, unknown>, overrides);
  return { adapters, calls };
};
const command = { argv: ['echo', 'ok'], projectCwd: '/project', timeoutMs: 100, outputLimit: 1024 };

describe('operational Hook Action adapters', () => {
  it('executes command through the controlled process port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.command(command)).toEqual({ stdout: 'ok', exitCode: 0 });
    expect(calls.at(-1)).toMatchObject(['process', { argv: ['echo', 'ok'] }]);
  });
  it('uses the Project cwd', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.at(-1)?.[1]).toMatchObject({ cwd: '/project' });
  });
  it('forwards timeout and output limit', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.at(-1)?.[1]).toMatchObject({ timeoutMs: 100, outputLimit: 1024 });
  });
  it('forwards command cancellation', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.command({ ...command, signal: controller.signal });
    expect(calls.at(-1)?.[1]).toMatchObject({ signal: controller.signal });
  });
  it('rejects non-zero process exit with a stable error', async () => {
    const { adapters } = setup({ process: { execute: async () => ({ exitCode: 7, stderr: 'private' }) } });
    await expect(adapters.command(command)).rejects.toThrow('HOOK_PROCESS_NON_ZERO_EXIT');
  });
  it('resolves a script then executes it through the same process boundary', async () => {
    const { adapters, calls } = setup();
    await adapters.script({ scriptId: 'cleanup', args: ['--safe'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 });
    expect(calls.at(-1)?.[1]).toMatchObject({ argv: ['/scripts/run', '--safe'], cwd: '/project' });
  });
  it('rejects a removed registration, unauthorized script, invalid args, and limits before process start', async () => {
    const { adapters, calls } = setup();
    await expect(adapters.script({ scriptId: 'missing', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_NOT_FOUND',
    );
    await expect(adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 0, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_INVALID_LIMITS',
    );
    expect(calls.some(([kind]) => kind === 'process')).toBe(false);
    const denied = setup({
      authority: {
        assertAllowed: async () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    });
    await expect(denied.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_ACTION_PERMISSION_DENIED',
    );
    expect(denied.calls.some(([kind]) => kind === 'process')).toBe(false);
    const constrained = setup({ scripts: { resolve: async () => ({ argv: ['/bin/echo'], allowedArgs: ['--safe'] }) } });
    await expect(
      constrained.adapters.script({ scriptId: 'cleanup', args: ['--unsafe'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 }),
    ).rejects.toThrow('HOOK_SCRIPT_INVALID_ARGUMENTS');
    expect(constrained.calls.some(([kind]) => kind === 'process')).toBe(false);
    const required = setup({ scripts: { resolve: async () => ({ argv: ['/bin/echo'], arguments: [{ required: true, type: 'number' }] }) } });
    await expect(required.adapters.script({ scriptId: 'cleanup', args: ['text'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_INVALID_ARGUMENTS',
    );
    expect(required.calls.some(([kind]) => kind === 'process')).toBe(false);
  });
  it('forwards script timeout and cancellation, rejects nonzero exit, and bounds returned output', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64, signal: controller.signal });
    expect(calls.at(-1)?.[1]).toMatchObject({ timeoutMs: 50, outputLimit: 64, signal: controller.signal });
    controller.abort();
    await expect(
      adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64, signal: controller.signal }),
    ).rejects.toThrow('HOOK_SCRIPT_CANCELLED');
    const failing = setup({ process: { execute: async () => ({ exitCode: 7, stderr: 'private' }) } });
    await expect(failing.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_PROCESS_NON_ZERO_EXIT',
    );
    const bounded = setup({ process: { execute: async () => ({ stdout: 'private-output', exitCode: 0 }) } });
    expect((await bounded.adapters.script({ scriptId: 'cleanup', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 4 })).stdout).toBe('priv');
  });
  it('rejects inline script code in drafts and records redacted script execution evidence', async () => {
    const draft = HookActionConfigSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'script',
      enabled: true,
      order: 0,
      condition: null,
      script: { type: 'script', id: 'cleanup' },
      args: [],
      timeoutMs: 50,
      outputLimit: 64,
      code: 'private-inline-code',
    });
    expect(draft.success).toBe(false);
    const { adapters } = setup();
    const events: unknown[] = [];
    await new HookRuntimeCoordinator().execute({
      plan: {
        event: { boundary: 'tool', phase: 'after' },
        revision: 'script-plan',
        definitions: [
          { id: 'hook', actions: [{ id: 'action', applicable: true, expression: 'always', config: { kind: 'script' }, failurePolicy: { kind: 'stop' } }] },
        ],
      },
      state: {},
      onEvent: (event) => {
        events.push(event);
      },
      executeAction: async () => {
        await adapters.script({ scriptId: 'cleanup', args: ['private-arg'], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 });
        return {};
      },
    });
    expect(events).toMatchObject([{ status: 'started' }, { status: 'completed' }]);
    expect(JSON.stringify(events)).not.toContain('private-arg');
  });
  it('rejects a missing script reference before process execution', async () => {
    const { adapters, calls } = setup();
    await expect(adapters.script({ scriptId: 'missing', args: [], projectCwd: '/project', timeoutMs: 50, outputLimit: 64 })).rejects.toThrow(
      'HOOK_SCRIPT_NOT_FOUND',
    );
    expect(calls.some(([kind]) => kind === 'process')).toBe(false);
  });
  it('executes a Tool through the existing Tool port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.tool({ toolName: 'read_file', payload: { path: 'a' } })).toEqual({ output: { ok: true } });
    expect(calls.at(-1)).toMatchObject(['tool', { name: 'read_file', input: { path: 'a' } }]);
  });
  it('executes MCP through the existing MCP port', async () => {
    const { adapters, calls } = setup();
    expect(await adapters.mcp({ server: 'github', toolName: 'search', payload: { q: 'x' } })).toEqual({ output: { ok: true } });
    expect(calls.at(-1)).toMatchObject(['mcp', { server: 'github', toolName: 'search', input: { q: 'x' } }]);
  });
  it('checks command authority before process execution', async () => {
    const { adapters, calls } = setup();
    await adapters.command(command);
    expect(calls.map(([kind]) => kind)).toEqual(['authority', 'process']);
  });
  it('checks Tool authority before Tool execution', async () => {
    const { adapters, calls } = setup();
    await adapters.tool({ toolName: 'read_file', payload: {} });
    expect(calls.map(([kind]) => kind)).toEqual(['authority', 'tool']);
  });
  it('does not elevate authority when permission is denied', async () => {
    const { adapters, calls } = setup({
      authority: {
        assertAllowed: async () => {
          throw new Error('HOOK_ACTION_PERMISSION_DENIED');
        },
      },
    });
    await expect(adapters.tool({ toolName: 'write_file', payload: {} })).rejects.toThrow('HOOK_ACTION_PERMISSION_DENIED');
    expect(calls.some(([kind]) => kind === 'tool')).toBe(false);
  });
  it('forwards one AbortSignal to Tool and MCP ports', async () => {
    const controller = new AbortController();
    const { adapters, calls } = setup();
    await adapters.tool({ toolName: 'read_file', payload: {}, signal: controller.signal });
    await adapters.mcp({ server: 'github', toolName: 'search', payload: {}, signal: controller.signal });
    expect(calls.filter(([kind]) => kind === 'tool' || kind === 'mcp').map(([, value]) => (value as { signal: AbortSignal }).signal)).toEqual([
      controller.signal,
      controller.signal,
    ]);
  });
  it('returns bounded process output without inspecting environment secrets', async () => {
    const { adapters } = setup({
      process: { execute: async ({ outputLimit }: { outputLimit: number }) => ({ stdout: 'x'.repeat(outputLimit), exitCode: 0 }) },
    });
    expect((await adapters.command({ ...command, outputLimit: 4 })).stdout).toBe('xxxx');
  });
});
