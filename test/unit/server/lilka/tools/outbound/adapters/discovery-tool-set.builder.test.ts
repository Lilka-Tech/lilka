import { describe, expect, it, mock } from 'bun:test';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

function buildBuilder() {
  const discoveryService = {
    search: mock(async () => [{ name: 'file_read', description: 'reads a file', kind: 'builtin', scope: 'builtin' }]),
    execute: mock(async () => ({ result: 'tool executed' })),
    findMcp: mock(async () => [{ name: 'brave_search', description: 'search', server: 'brave' }]),
    executeMcp: mock(async () => ({ result: 'mcp executed' })),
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
});
