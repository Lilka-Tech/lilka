import { describe, expect, it } from 'bun:test';
import { McpRouter } from '@/server/lilka/mcps/inbound/routers/mcp.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('McpRouter', () => {
  it('delegates queryMcps to use-case', async () => {
    const mcps = [
      {
        id: '1',
        name: 'Test',
        transport: 'stdio' as any,
        createdAt: new Date(),
        updatedAt: new Date(),
        tools: [],
      },
    ] as any[];

    let connected = false;
    const router = new McpRouter(
      createPinoLoggerMock() as any,
      { execute: async () => mcps } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { isConnected: () => connected } as any,
    );

    const result = await router.queryMcps();
    expect(result).toEqual(mcps.map((mcp) => ({ ...mcp, connectionStatus: 'disconnected' })));
    connected = true;
    expect((await router.queryMcps())[0]).toMatchObject({ tools: [], connectionStatus: 'connected' });
    connected = false;
    mcps[0].tools = [{ id: 'cached', name: 'cached' }];
    expect(await router.queryMcpById({ id: '1' as any })).toMatchObject({ connectionStatus: 'disconnected' });
  });
});
