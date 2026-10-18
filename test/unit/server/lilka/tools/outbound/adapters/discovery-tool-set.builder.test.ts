import { describe, expect, it, mock } from 'bun:test';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

function buildBuilder(discoveryOverrides: Partial<Record<'search' | 'execute' | 'findMcp' | 'executeMcp', unknown>> = {}) {
  const discoveryService = {
    search: mock(async () => [{ name: 'file_read', description: 'reads a file' }]),
    execute: mock(async () => ({ result: 'tool executed' })),
    findMcp: mock(async () => [{ name: 'brave.search', description: 'web search' }]),
    executeMcp: mock(async () => ({ result: 'mcp executed' })),
    ...discoveryOverrides,
  } as any;
  const registry = new BackgroundProcessRegistry(mockLogger);
  const builder = new DiscoveryToolSetBuilder(mockLogger, discoveryService, registry);
  return { builder, discoveryService, registry };
}

describe('DiscoveryToolSetBuilder', () => {
  it('builds no tools when neither tool nor MCP names are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build([], []);
    expect(Object.keys(tools)).toEqual([]);
  });

  it('builds search_tools and execute_tool when tool names are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build(['file_read'], []);
    expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
  });

  it('builds find_mcp and execute_mcp when MCP names are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build([], ['brave']);
    expect(Object.keys(tools).sort()).toEqual(['execute_mcp', 'find_mcp']);
  });

  it('builds all four discovery tools when both are permitted', async () => {
    const { builder } = buildBuilder();
    const tools = await builder.build(['file_read'], ['brave']);
    expect(Object.keys(tools).sort()).toEqual(['execute_mcp', 'execute_tool', 'find_mcp', 'search_tools']);
  });

  it('search_tools.execute delegates to ToolDiscoveryService.search with the permitted names', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read', 'git_status'], [])) as any;

    await tools.search_tools.execute({ query: 'file', include_schema: true });

    expect(discoveryService.search).toHaveBeenCalledWith('file', true, ['file_read', 'git_status'], expect.objectContaining({ subagentDiscovery: undefined }));
  });

  it('execute_tool.execute blocks by default and returns the discovery service result directly', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read'], [])) as any;

    const result = await tools.execute_tool.execute({ name: 'file_read', args: { path: '/tmp/x' } });

    expect(discoveryService.execute).toHaveBeenCalledWith('file_read', { path: '/tmp/x' }, ['file_read'], undefined, [], {
      attachedSkills: undefined,
      subagentDiscovery: undefined,
    });
    expect(result).toEqual({ result: 'tool executed' });
  });

  it('execute_tool.execute falls back through args/arguments/parameters to find the tool input', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['calculate'], [])) as any;

    await tools.execute_tool.execute({ name: 'calculate', parameters: { expression: '1+1' } });

    expect(discoveryService.execute).toHaveBeenCalledWith('calculate', { expression: '1+1' }, ['calculate'], undefined, [], expect.anything());
  });

  it('execute_tool.execute recovers sibling-flattened args when the model omits the args envelope', async () => {
    // Some models emit { name, path } instead of { name, args: { path } }. The inner
    // tool must still receive { path } rather than an empty object (which would fail
    // schema validation with "must have required property path").
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['dir_list'], [])) as any;

    await tools.execute_tool.execute({ name: 'dir_list', path: '/Users/caleul/Documents/Work/Projects/lilka' });

    expect(discoveryService.execute).toHaveBeenCalledWith(
      'dir_list',
      { path: '/Users/caleul/Documents/Work/Projects/lilka' },
      ['dir_list'],
      undefined,
      [],
      expect.anything(),
    );
  });

  it('execute_mcp.execute recovers sibling-flattened args when the model omits the args envelope', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build([], ['brave'])) as any;

    await tools.execute_mcp.execute({ name: 'brave.search', query: 'lilka' });

    expect(discoveryService.executeMcp).toHaveBeenCalledWith('brave.search', { query: 'lilka' }, ['brave'], undefined);
  });

  it('execute_tool.execute runs in the background and returns a processId when blocking is false', async () => {
    const { builder, registry } = buildBuilder();
    const tools = (await builder.build(['file_read'], [], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    const result = (await tools.execute_tool.execute({ name: 'file_read', args: {}, blocking: false })) as { processId: string; status: string };

    expect(result.status).toBe('running');
    expect(result.processId).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(result.processId)).toMatchObject({ status: 'completed', result: { result: 'tool executed' } });
  });

  it('find_mcp.execute delegates to ToolDiscoveryService.findMcp with the permitted MCP names', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build([], ['brave', 'github'])) as any;

    await tools.find_mcp.execute({ query: 'search' });

    expect(discoveryService.findMcp).toHaveBeenCalledWith('search', false, ['brave', 'github']);
  });

  it('execute_mcp.execute blocks by default and namespaces background processes with "mcp:"', async () => {
    const { builder, discoveryService, registry } = buildBuilder();
    const tools = (await builder.build([], ['brave'], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    const blocking = await tools.execute_mcp.execute({ name: 'brave.search', args: { query: 'lilka' } });
    expect(discoveryService.executeMcp).toHaveBeenCalledWith('brave.search', { query: 'lilka' }, ['brave'], undefined);
    expect(blocking).toEqual({ result: 'mcp executed' });

    const background = (await tools.execute_mcp.execute({ name: 'brave.search', args: {}, blocking: false })) as { processId: string; status: string };
    expect(background.status).toBe('running');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(background.processId)?.toolName).toBe('mcp:brave.search');
  });
});

it('does not advertise delegation tools without a native discovery executor', async () => {
  const { builder, discoveryService } = buildBuilder();
  const tools = await builder.build(['spawn_subagent', 'spawn_subagent_team']);
  expect(Object.keys(tools)).toEqual([]);
  const mixed = await builder.build(['spawn_subagent', 'file_read']);
  await (mixed.search_tools as any).execute({ query: '', include_schema: false });
  expect(discoveryService.search).toHaveBeenCalledWith('', false, ['file_read'], expect.any(Object));
});
