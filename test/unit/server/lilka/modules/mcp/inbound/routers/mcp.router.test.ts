import { describe, expect, it } from 'bun:test';
import { McpFormatter } from '@/server/lilka/mcp/inbound/formatters/mcp.formatter';
import { McpRouter } from '@/server/lilka/mcp/inbound/routers/mcp.router';

describe('McpRouter', () => {
  it('delegates queryMcps to service', async () => {
    const mcps = [
      {
        id: '1',
        name: 'Test',
        transport: 'stdio',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as any[];

    const formatter = new McpFormatter();
    const router = new McpRouter(
      {
        queryMcps: async () => mcps,
      } as any,
      formatter,
    );

    const result = await router.queryMcps();
    expect(result).toEqual(formatter.toDtoList(mcps));
  });
});
