import { describe, expect, it } from 'bun:test';
import { PluginMcpSecretResolverService } from '@/server/lilka/mcps/domain/services/plugin-mcp-secret-resolver.service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

describe('PluginMcpSecretResolverService', () => {
  it('resolves plugin references without changing ordinary MCP values', async () => {
    const service = new PluginMcpSecretResolverService({ query: async () => [{ name: 'GITHUB_TOKEN', value: 'secret-value' }] } as never);
    const result = await service.resolve({
      id: 'mcp',
      name: 'plugin/mcp',
      transport: McpTransport.STDIO,
      originCapabilityId: 'component',
      envData: { GITHUB_TOKEN: '${GITHUB_TOKEN}', MCP_MODE: 'safe' },
    } as never);
    expect(result).toEqual({ GITHUB_TOKEN: 'secret-value', MCP_MODE: 'safe' });
  });

  it('does not query storage for ordinary MCPs', async () => {
    const service = new PluginMcpSecretResolverService({
      query: () => {
        throw new Error('should not query');
      },
    } as never);
    expect(await service.resolve({ envData: { MCP_MODE: 'safe' } } as never)).toEqual({ MCP_MODE: 'safe' });
  });

  it('reports only the missing secret name', async () => {
    const service = new PluginMcpSecretResolverService({ query: async () => [] } as never);
    await expect(service.resolve({ originCapabilityId: 'component', envData: { API_TOKEN: '${API_TOKEN}' } } as never)).rejects.toThrow('API_TOKEN');
  });
});
