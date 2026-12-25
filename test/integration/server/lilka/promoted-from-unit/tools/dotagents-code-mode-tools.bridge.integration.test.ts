import { describe, expect, it } from 'bun:test';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { DotAgentsCodeModeCapabilityService } from '@/server/lilka/tools/application/services/dotagents-code-mode-capability.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';

const logger = { debug() {}, info() {}, warn() {}, error() {} } as never;

async function collect(stream: AsyncIterable<unknown>) {
  const events: Array<Record<string, unknown>> = [];
  let final: unknown;
  for await (const item of stream) {
    if (item && typeof item === 'object' && 'codeModeEvent' in item) events.push((item as { codeModeEvent: Record<string, unknown> }).codeModeEvent);
    else final = item;
  }
  return { events, final };
}

describe('Code mode execution via execute_tools and DotAgentsCodeModeCapabilityService', () => {
  it('runs execute_tools({ code_mode: true, code }) through DiscoveryToolSetBuilder + CodeModeRunnerService and tags nested events with the parent call', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
      values: () => [...registered.values()],
    } as never;

    registered.set('echo', {
      name: 'echo',
      group: 'workspace',
      description: 'Multiplies value by 10',
      parametersSchema: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
      },
      execute: async (args) => {
        const record = (args ?? {}) as Record<string, unknown>;
        calls.push(['echo', record]);
        return Number(record.value) * 10;
      },
    });

    const discoveryService = new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as never);
    const builder = new DiscoveryToolSetBuilder(logger, discoveryService, new BackgroundProcessRegistry(logger), new CodeModeRunnerService());

    // Retired top-level `execute` permission must be filtered out; only the G2 surface is exposed.
    const tools = (await builder.build(['echo', 'execute'], [])) as Record<string, { execute: (input: unknown, options?: { toolCallId?: string }) => unknown }>;
    expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);

    const { events, final } = await collect(
      tools.execute_tools.execute(
        {
          code_mode: true,
          code: 'const first = await tools.echo({ value: 2 });\nconst second = await tools.echo({ value: 3 });\nreturn first + second;',
        },
        { toolCallId: 'parent-1' },
      ) as AsyncIterable<unknown>,
    );

    expect(calls).toEqual([
      ['echo', { value: 2 }],
      ['echo', { value: 3 }],
    ]);
    expect(final).toBe(50);
    expect(events.filter((event) => event.type === 'code-mode-tool-call')).toHaveLength(2);
    expect(events.filter((event) => event.type === 'code-mode-tool-result')).toHaveLength(2);
    expect(events.every((event) => event.parentToolCallId === 'parent-1')).toBe(true);
  }, 20_000);

  it('runs code through DotAgentsCodeModeCapabilityService directly and fails cleanly when code mode has no dispatcher', async () => {
    const capability = new DotAgentsCodeModeCapabilityService(new CodeModeRunnerService());
    const calls: Array<[string, Record<string, unknown>]> = [];
    const bound = capability.build({
      codeMode: {
        parentToolCallId: 'parent-cap-1',
        dispatch: async (name, args) => {
          calls.push([name, args]);
          return Number(args.value) * 10;
        },
      },
    }) as { run: (input: unknown) => AsyncIterable<unknown> };

    const { events, final } = await collect(
      bound.run({
        code: 'const first = await tools.echo({ value: 2 });\nconst second = await tools.echo({ value: 3 });\nreturn first + second;',
      }),
    );

    expect(calls).toEqual([
      ['echo', { value: 2 }],
      ['echo', { value: 3 }],
    ]);
    expect(final).toBe(50);
    expect(events.filter((event) => event.type === 'code-mode-tool-call')).toHaveLength(2);
    expect(events.filter((event) => event.type === 'code-mode-tool-result')).toHaveLength(2);
    expect(events.every((event) => event.parentToolCallId === 'parent-cap-1')).toBe(true);

    const unbound = capability.build({}) as { run: (input: unknown) => AsyncIterable<unknown> };
    expect(() => unbound.run({ code: 'return 1;' })).toThrow(/unavailable/);
  }, 20_000);
});
