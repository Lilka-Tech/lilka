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

    const router = new McpRouter(
      createPinoLoggerMock() as any,
      { execute: async () => mcps } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
    );

    const result = await router.queryMcps();
    expect(result).toEqual(mcps);
  });
});
