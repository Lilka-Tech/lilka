import { describe, expect, it } from 'bun:test';
import { ExternalMcpMemoryProvisioningService } from '@/server/lilka/memory-strategies/domain/services/external-mcp-memory-provisioning.service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const mcpId = '00000000-0000-0000-0000-000000000099';

describe('ExternalMcpMemoryProvisioningService', () => {
  it('creates and connects MemPalace MCP when enabling external memory strategy', async () => {
    const created: any[] = [];
    const service = new ExternalMcpMemoryProvisioningService(
      { info: () => {}, warn: () => {} } as any,
      {
        findAll: async () => [],
        findById: async (id: string) => ({ id, name: 'MemPalace', tools: [] }),
      } as any,
      { isConnected: () => false } as any,
      {
        execute: async (data: any) => {
          created.push(data);
          return { id: mcpId, name: data.name, transport: data.transport };
        },
      } as any,
      {
        execute: async () => ({
          id: mcpId,
          name: 'MemPalace',
          tools: [{ name: 'mempalace_mempalace_search', sourceName: 'mempalace_search' }],
        }),
      } as any,
      { execute: async () => {} } as any,
    );

    const config = await service.provision({ provider: 'mempalace' });

    expect(created[0]).toMatchObject({
      name: 'MemPalace',
      transport: McpTransport.STDIO,
      command: 'bunx',
      args: ['-y', '@mempalace/core', 'mcp'],
    });
    expect(config).toMatchObject({
      provider: 'mempalace',
      mcpId,
      searchToolName: 'mempalace_mempalace_search',
      searchSourceToolName: 'mempalace_search',
    });
  });

  it('reuses an existing MCP server with the MemPalace name', async () => {
    let created = 0;
    const service = new ExternalMcpMemoryProvisioningService(
      { info: () => {}, warn: () => {} } as any,
      {
        findAll: async () => [{ id: mcpId, name: 'MemPalace', tools: [{ name: 'mempalace_mempalace_search', sourceName: 'mempalace_search' }] }],
        findById: async () => ({
          id: mcpId,
          name: 'MemPalace',
          tools: [{ name: 'mempalace_mempalace_search', sourceName: 'mempalace_search' }],
        }),
      } as any,
      { isConnected: () => true } as any,
      {
        execute: async () => {
          created += 1;
          throw new Error('should not create');
        },
      } as any,
      {
        execute: async () => {
          throw new Error('should not connect when already connected');
        },
      } as any,
      { execute: async () => {} } as any,
    );

    const config = await service.provision({ mcpId });

    expect(created).toBe(0);
    expect(config.mcpId).toBe(mcpId);
    expect(config.searchToolName).toBe('mempalace_mempalace_search');
  });
});
