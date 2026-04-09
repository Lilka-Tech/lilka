import { describe, expect, it } from 'bun:test';
import { McpService } from '@/server/modules/lilka/mcp/domain/services/mcp.service';

describe('McpService', () => {
  it('queries MCPS with descending order', async () => {
    let capturedArgs: any;

    const service = new McpService(
      {
        find: async (args: any) => {
          capturedArgs = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => ({ ...data, id: 'mcp-1' }),
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      { connectMcp: async () => {}, disconnectMcp: () => {} } as any,
      { emit: () => {} } as any,
    );

    await service.queryMcps();
    expect(capturedArgs.order.createdAt).toBe('DESC');
  });

  it('creates and connects an MCP', async () => {
    let connectedMcp: any;

    const service = new McpService(
      {
        find: async () => [],
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => ({ ...data, id: 'mcp-1' }),
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        connectMcp: async (mcp: any) => {
          connectedMcp = mcp;
        },
        disconnectMcp: () => {},
      } as any,
      { emit: () => {} } as any,
    );

    await service.createMcp({ name: 'Test', transport: 'stdio', command: 'echo' } as any);
    expect(connectedMcp.name).toBe('Test');
  });
});
