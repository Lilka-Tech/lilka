import { describe, expect, it, mock } from 'bun:test';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

function buildBuilder(definitions: Record<string, any> = {}) {
  const discoveryService = {
    search: mock(async () => [{ name: 'file_read', description: 'reads a file', kind: 'builtin', scope: 'builtin' }]),
    execute: mock(async () => ({ result: 'tool executed' })),
    findMcp: mock(async () => [{ name: 'brave_search', description: 'search', server: 'brave' }]),
    executeMcp: mock(async () => ({ result: 'mcp executed' })),
    hasExecutableTool: mock(() => false),
    getDefinition: mock((name: string) => definitions[name] ?? null),
  } as any;
  const registry = new BackgroundProcessRegistry(mockLogger);
  const builder = new DiscoveryToolSetBuilder(mockLogger, discoveryService, registry);
  return { builder, discoveryService, registry };
}

describe('DiscoveryToolSetBuilder (tool and MCP proxies)', () => {
  it('builds no tools when no tools or MCPs are permitted', async () => {
    const { builder } = buildBuilder();
    expect(Object.keys(await builder.build([], []))).toEqual([]);
  });

  it('builds search_tools and execute_tool when tool names are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build(['file_read'], []);
    expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
  });

  it('builds the unified proxies when only MCP servers are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build([], ['brave']);
    expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
  });

  it('builds a single proxy pair when tools and MCPs are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build(['file_read'], ['brave']);
    expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
  });

  it('search_tools delegates to ToolDiscoveryService.search with the permitted capabilities', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read', 'git_status'], ['github'])) as any;

    await tools.search_tools.execute({ query: 'file', include_schema: true });

    expect(discoveryService.search).toHaveBeenCalledWith('file', true, ['file_read', 'git_status'], expect.objectContaining({ permittedMcpNames: ['github'] }));
  });

  it('execute_tool forwards parsed arguments and the permitted scope', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read'], [])) as any;

    const result = await tools.execute_tool.execute({ name: 'file_read', arguments: { path: '/tmp/x' } });

    expect(discoveryService.execute).toHaveBeenCalledWith('file_read', { path: '/tmp/x' }, ['file_read'], undefined, [], expect.any(Object));
    expect(result).toEqual({ result: 'tool executed' });
  });

  it('execute_tool falls back through arguments/args/parameters', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['calculate'], [])) as any;

    await tools.execute_tool.execute({ name: 'calculate', parameters: { expression: '1+1' } });

    expect(discoveryService.execute).toHaveBeenCalledWith('calculate', { expression: '1+1' }, ['calculate'], undefined, [], expect.any(Object));
  });

  it('execute_tool recovers sibling-flattened arguments', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['dir_list'], [])) as any;

    await tools.execute_tool.execute({ name: 'dir_list', path: '/workspace' });

    expect(discoveryService.execute).toHaveBeenCalledWith('dir_list', { path: '/workspace' }, ['dir_list'], undefined, [], expect.any(Object));
  });

  it('execute_tool runs in the background and returns a processId in ASYNC mode', async () => {
    const { builder, registry } = buildBuilder();
    const tools = (await builder.build(['file_read'], [], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    const result = (await tools.execute_tool.execute({ name: 'file_read', arguments: {}, blocking: false })) as { processId: string; status: string };

    expect(result.status).toBe('running');
    expect(result.processId).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(result.processId)).toMatchObject({ status: 'completed', result: { result: 'tool executed' } });
  });

  it('does not advertise delegation tools without a native interceptor', async () => {
    const { builder, discoveryService } = buildBuilder();
    expect(Object.keys(await builder.build(['spawn_subagent', 'spawn_subagent_team']))).toEqual([]);
    const mixed = await builder.build(['spawn_subagent', 'file_read']);
    await (mixed.search_tools as any).execute({ query: '', include_schema: false });
    expect(discoveryService.search).toHaveBeenCalledWith('', false, ['file_read'], expect.any(Object));
  });

  it('advertises a delegation tool backed by a DotAgents bridge even without the interceptor', async () => {
    const { builder, discoveryService } = buildBuilder();
    discoveryService.hasExecutableTool = mock((name: string) => name === 'inspect_subagent_delivery');

    const tools = await builder.build(['inspect_subagent_delivery', 'spawn_subagent']);

    expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
    await (tools.search_tools as any).execute({ query: '', include_schema: false });
    expect(discoveryService.search).toHaveBeenCalledWith('', false, ['inspect_subagent_delivery'], expect.any(Object));
  });

  it('execute_tool routes MCP candidates through the same discovery service', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build([], ['brave'])) as any;

    await tools.execute_tool.execute({ name: 'brave_search', arguments: { q: 'lilka' } });

    expect(discoveryService.execute).toHaveBeenCalledWith(
      'brave_search',
      { q: 'lilka' },
      [],
      undefined,
      [],
      expect.objectContaining({ permittedMcpNames: ['brave'] }),
    );
  });

  it('execute_tool also runs MCP tools in the background in ASYNC mode', async () => {
    const { builder, registry } = buildBuilder();
    const tools = (await builder.build([], ['brave'], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    const result = (await tools.execute_tool.execute({ name: 'brave_search', arguments: { q: 'lilka' }, blocking: false })) as {
      processId: string;
      status: string;
    };

    expect(result).toMatchObject({ status: 'running', tool: 'brave_search' });
    expect(result.processId).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(result.processId)).toMatchObject({ status: 'completed', result: { result: 'tool executed' } });
  });

  it('exposes a direct tool by name and keeps it out of the proxy catalog', async () => {
    let capturedScope: any;
    const { builder, discoveryService } = buildBuilder({
      execute: {
        name: 'execute',
        description: 'runs code',
        parametersSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
        directExpose: true,
        execute: async function* (_input: unknown, _abortSignal?: AbortSignal, scope?: unknown) {
          capturedScope = scope;
          yield 'partial';
          yield 'final';
        },
      },
    });
    const tools = (await builder.build(['execute', 'file_read'], [])) as any;

    expect(Object.keys(tools).sort()).toEqual(['execute', 'execute_tool', 'search_tools']);
    await tools.search_tools.execute({ query: '', include_schema: false });
    expect(discoveryService.search).toHaveBeenCalledWith('', false, ['file_read'], expect.any(Object));

    const values: unknown[] = [];
    for await (const value of tools.execute.execute({ code: 'return 1' }, { toolCallId: 'call-1' })) values.push(value);
    expect(values).toEqual(['partial', 'final']);
    expect(capturedScope.codeMode.parentToolCallId).toBe('call-1');

    await capturedScope.codeMode.dispatch('file_read', { path: '/tmp/x' });
    expect(discoveryService.execute).toHaveBeenCalledWith('file_read', { path: '/tmp/x' }, ['file_read'], undefined, [], expect.any(Object));

    await expect(capturedScope.codeMode.dispatch('execute', {})).rejects.toThrow(/not available inside execute/);
    await capturedScope.codeMode.dispatch('search_tools', { query: 'file', include_schema: true });
    expect(discoveryService.search).toHaveBeenLastCalledWith('file', true, ['file_read'], expect.any(Object));
    await capturedScope.codeMode.dispatch('execute_tool', { name: 'file_read', args: { path: '/tmp/y' } });
    expect(discoveryService.execute).toHaveBeenLastCalledWith('file_read', { path: '/tmp/y' }, ['file_read'], undefined, [], expect.any(Object));
  });

  it('streams a direct tool flagged as streaming even when execute is a plain function', async () => {
    const { builder } = buildBuilder({
      streamer: {
        name: 'streamer',
        description: 'streams',
        parametersSchema: { type: 'object', properties: {} },
        directExpose: true,
        streaming: true,
        execute: () =>
          (async function* () {
            yield 'a';
            yield 'b';
          })(),
      },
    });
    const tools = (await builder.build(['streamer'], [])) as any;

    const values: unknown[] = [];
    for await (const value of tools.streamer.execute({}, { toolCallId: 'call-2' })) values.push(value);
    expect(values).toEqual(['a', 'b']);
  });
});
