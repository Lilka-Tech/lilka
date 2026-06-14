import { describe, expect, it } from 'bun:test';
import { McpPackageMapper } from '@/server/lilka/packages/outbound/mappers/mcp-package.mapper';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const mapper = new McpPackageMapper();

describe('McpPackageMapper', () => {
  it('maps MCP export view to package format with envTemplate instead of secrets', () => {
    const result = mapper.toPackageMcp({
      name: 'github',
      transport: McpTransport.STDIO,
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      url: null,
      envData: { GITHUB_TOKEN: 'ghp_secret_value' },
    });

    expect(result.name).toBe('github');
    expect(result.transport).toBe(McpTransport.STDIO);
    expect(result.command).toBe('npx');
    expect(result.args).toEqual(['-y', '@modelcontextprotocol/server-github']);
    expect(result.envTemplate).toEqual({ GITHUB_TOKEN: '' });
    expect(result).not.toHaveProperty('envData');
  });

  it('maps null env data to null envTemplate', () => {
    const result = mapper.toPackageMcp({
      name: 'local',
      transport: McpTransport.STREAMABLE_HTTP,
      command: null,
      args: null,
      url: 'https://example.com/mcp',
      envData: null,
    });

    expect(result.envTemplate).toBeNull();
    expect(result.url).toBe('https://example.com/mcp');
  });
});
