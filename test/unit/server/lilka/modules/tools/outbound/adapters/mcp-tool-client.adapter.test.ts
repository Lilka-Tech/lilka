import { describe, expect, it, mock } from 'bun:test';
import { McpToolClientAdapter } from '@/server/lilka/tools/outbound/adapters/mcp-tool-client.adapter';

describe('McpToolClientAdapter', () => {
  it('listTools delegates to QueryMcpToolsUseCase with the given MCP names', async () => {
    const descriptors = [{ name: 'search', description: 'Searches the web', mcpName: 'brave', inputSchema: {} }];
    const queryMcpTools = { execute: mock(async () => descriptors) } as any;
    const executeMcpTool = { execute: mock(async () => ({})) } as any;
    const adapter = new McpToolClientAdapter(queryMcpTools, executeMcpTool);

    const result = await adapter.listTools(['brave', 'github']);

    expect(queryMcpTools.execute).toHaveBeenCalledWith(['brave', 'github']);
    expect(result).toBe(descriptors);
  });

  it('executeTool delegates to ExecuteMcpToolUseCase with name, args, and abort signal', async () => {
    const queryMcpTools = { execute: mock(async () => []) } as any;
    const executeMcpTool = { execute: mock(async () => ({ ok: true })) } as any;
    const adapter = new McpToolClientAdapter(queryMcpTools, executeMcpTool);
    const controller = new AbortController();

    const result = await adapter.executeTool('brave.search', { query: 'lilka' }, controller.signal);

    expect(executeMcpTool.execute).toHaveBeenCalledWith('brave.search', { query: 'lilka' }, controller.signal);
    expect(result).toEqual({ ok: true });
  });

  it('executeTool works without an abort signal', async () => {
    const queryMcpTools = { execute: mock(async () => []) } as any;
    const executeMcpTool = { execute: mock(async () => 'done') } as any;
    const adapter = new McpToolClientAdapter(queryMcpTools, executeMcpTool);

    const result = await adapter.executeTool('brave.search', {});

    expect(executeMcpTool.execute).toHaveBeenCalledWith('brave.search', {}, undefined);
    expect(result).toBe('done');
  });

  it('propagates errors thrown by the underlying use case', async () => {
    const queryMcpTools = { execute: mock(async () => []) } as any;
    const executeMcpTool = {
      execute: mock(async () => {
        throw new Error('mcp server unreachable');
      }),
    } as any;
    const adapter = new McpToolClientAdapter(queryMcpTools, executeMcpTool);

    await expect(adapter.executeTool('brave.search', {})).rejects.toThrow('mcp server unreachable');
  });
});
