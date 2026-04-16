import { describe, expect, it } from 'bun:test';
import { McpFormatter } from '@/server/lilka/mcp/inbound/formatters/mcp.formatter';
import { McpRouter } from '@/server/lilka/mcp/inbound/routers/mcp.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('McpRouter', () => {
  it('delegates queryMcps to use-case', async () => {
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
      createPinoLoggerMock() as any,
      { execute: async () => mcps } as any,
      { execute: async () => null } as any,
      { execute: async () => ({ mcp: mcps[0], connect: { success: true } }) } as any,
      { execute: async () => ({ mcp: mcps[0], connect: { success: true } }) } as any,
      { execute: async () => undefined } as any,
      formatter,
    );

    const result = await router.queryMcps();
    expect(result).toEqual(formatter.toMcpListResponse(mcps));
  });
});
