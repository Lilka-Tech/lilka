import { describe, expect, it } from 'bun:test';
import { McpToolRepository } from '@/server/lilka/mcps/domain/repositories/mcp-tool.repository';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import { QueryMcpToolsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-tools.use-case';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { McpToolClientAdapter } from '@/server/lilka/tools/outbound/adapters/mcp-tool-client.adapter';

const logger: any = { info() {}, error() {} };
function fixture() {
  const servers = ['Fixture-A', 'Fixture A', 'Fixture A Extra'].map((name, index) => ({
    id: `mcp-${index}`,
    name,
    tools: [
      { mcpId: `mcp-${index}`, name: `${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_echo`, sourceName: 'echo', description: 'Echo', parametersSchema: {} },
    ],
  }));
  const repository = new McpToolRepository({ find: async () => servers } as any, logger);
  const calls: any[] = [];
  let response: any = { content: [{ type: 'text', text: 'owned result' }] };
  const client = new McpToolClientAdapter(
    new QueryMcpToolsUseCase(logger, repository),
    new ExecuteMcpToolUseCase(logger, repository, {
      isConnected: () => true,
      callTool: async (...args: any[]) => {
        calls.push(args);
        return response;
      },
    } as any),
  );
  const runtime = new CustomToolRuntimeService(
    {} as any,
    {} as any,
    {} as any,
    { findOneBy: async () => ({ mcpId: 'mcp-1' }) } as any,
    { findOneBy: async () => servers[1] } as any,
    client,
    {} as any,
    {} as any,
  );
  const execute = () =>
    (runtime as any).executeMcp({ type: 'mcp', serverRequirementRef: 'owned', remoteToolName: 'echo' }, 'project-a', 'owned-tool', {
      input: { marker: 'owned' },
      steps: {},
      secrets: {},
    });
  return {
    client,
    calls,
    execute,
    setResponse: (value: any) => {
      response = value;
    },
  };
}
describe('custom MCP binding identity', () => {
  it('lists only the exact server, excluding normalized-name collisions and prefixes', async () => {
    const { client } = fixture();
    expect((await client.listTools(['Fixture A'])).map((tool: any) => tool.mcpId)).toEqual(['mcp-1']);
  });
  it('calls sourceName on the bound server despite an identical public alias', async () => {
    const { execute, calls } = fixture();
    expect(await execute()).toEqual({ content: [{ type: 'text', text: 'owned result' }] });
    expect(calls).toEqual([['mcp-1', 'echo', { marker: 'owned' }, undefined]]);
  });
  it('propagates MCP domain failure instead of reporting execution success', async () => {
    const { execute, setResponse } = fixture();
    for (const response of [{ isError: true, content: [{ type: 'text', text: 'private failure' }] }, { error: 'private failure' }]) {
      setResponse(response);
      await expect(execute()).rejects.toThrow('Bound MCP tool failed');
    }
  });
});
