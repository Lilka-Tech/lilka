import { describe, expect, it } from 'bun:test';
import { McpRouter } from '@/server/modules/lilka/mcp/inbound/routers/mcp.router';

describe('McpRouter', () => {
  it('delegates queryMcps to service', async () => {
    const mcps = [{ id: '1', name: 'Test' }] as any[];

    const router = new McpRouter({
      queryMcps: async () => mcps,
    } as any);

    const result = await router.queryMcps();
    expect(result).toEqual(mcps);
  });
});
