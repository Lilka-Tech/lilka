import { afterEach, describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;
const ORIGINAL_PRIVATE_NETWORKS = process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS;

afterEach(() => {
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;

  if (ORIGINAL_PRIVATE_NETWORKS === undefined) delete process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS;
  else process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS = ORIGINAL_PRIVATE_NETWORKS;
});

describe('McpSecurityPolicyService', () => {
  it('rejects stdio commands outside the allowlist', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node,bun';
    const policy = new McpSecurityPolicyService();

    expect(() => policy.validateConfig({ transport: McpTransport.STDIO, command: 'sh' })).toThrow(BadRequestException);
  });

  it('accepts allowlisted stdio commands and sanitizes env keys', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node,bun';
    const policy = new McpSecurityPolicyService();

    const config = policy.validateConfig({
      transport: McpTransport.STDIO,
      command: 'node',
      envData: { API_TOKEN: 'secret' },
    });

    expect(config.command).toBe('node');
    expect(config.envData).toEqual({ API_TOKEN: 'secret' });
  });

  it('rejects unsafe env keys', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const policy = new McpSecurityPolicyService();

    expect(() =>
      policy.validateConfig({
        transport: McpTransport.STDIO,
        command: 'node',
        envData: { 'bad-key': 'secret' },
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects env keys outside the allowlist even when they are uppercase', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const policy = new McpSecurityPolicyService();

    expect(() =>
      policy.validateConfig({
        transport: McpTransport.STDIO,
        command: 'node',
        envData: { PATH: '/bin' },
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects remote MCP URLs with non-https protocols or private hosts', () => {
    const policy = new McpSecurityPolicyService();

    expect(() => policy.validateConfig({ transport: McpTransport.STREAMABLE_HTTP, url: 'http://example.com/mcp' })).toThrow(BadRequestException);
    expect(() => policy.validateConfig({ transport: McpTransport.STREAMABLE_HTTP, url: 'https://127.0.0.1/mcp' })).toThrow(BadRequestException);
    expect(() => policy.validateConfig({ transport: McpTransport.STREAMABLE_HTTP, url: 'https://[::ffff:127.0.0.1]/mcp' })).toThrow(BadRequestException);
    expect(() => policy.validateConfig({ transport: McpTransport.STREAMABLE_HTTP, url: 'https://user:pass@example.com/mcp' })).toThrow(BadRequestException);
    expect(() => policy.validateConfig({ transport: McpTransport.STREAMABLE_HTTP, url: 'https://metadata.internal/mcp' })).toThrow(BadRequestException);
  });

  it('rejects remote MCP hosts that resolve to private addresses', async () => {
    const policy = new McpSecurityPolicyService();

    await expect(policy.validateConfigWithResolvedHost({ transport: McpTransport.STREAMABLE_HTTP, url: 'https://127.0.0.1.nip.io/mcp' })).rejects.toThrow(
      'private address',
    );
  });

  it('does not inherit process.env when building stdio env', () => {
    process.env.SECRET_FROM_PROCESS = 'do-not-copy';
    const policy = new McpSecurityPolicyService();

    expect(policy.buildStdioEnvironment({ API_TOKEN: 'safe' })).toEqual({ API_TOKEN: 'safe' });
  });
});
