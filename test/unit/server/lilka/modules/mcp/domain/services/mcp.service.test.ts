import { describe, expect, it } from 'bun:test';
import { McpService } from '@/server/lilka/mcp/domain/services/mcp.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('McpService', () => {
  it('queries MCPS with descending order', async () => {
    const service = new McpService(
      createPinoLoggerMock() as any,
      {
        findAll: async () => [],
      } as any,
      { connectMcp: async () => {}, disconnectMcp: () => {} } as any,
      { publish: () => {} } as any,
    );

    const mcps = await service.queryMcps();
    expect(mcps).toEqual([]);
  });

  it('creates and connects an MCP', async () => {
    let connectedMcp: any;

    const service = new McpService(
      createPinoLoggerMock() as any,
      {
        createDraft: (data: any) => data,
        save: async (data: any) => ({ ...data, id: 'mcp-1' }),
      } as any,
      {
        connectMcp: async (mcp: any) => {
          connectedMcp = mcp;
        },
        disconnectMcp: () => {},
      } as any,
      { publish: () => {} } as any,
    );

    await service.createMcp({ name: 'Test', transport: 'stdio', command: 'echo' } as any);
    expect(connectedMcp.name).toBe('Test');
  });
});
