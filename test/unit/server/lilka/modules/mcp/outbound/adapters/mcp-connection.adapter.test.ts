import { afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';

const stdioOptions: Array<{ command: string; args?: string[]; env?: Record<string, string> }> = [];
const remoteUrls: URL[] = [];
const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;
const ORIGINAL_SECRET = process.env.SECRET_FROM_PROCESS;

mock.module('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: class {
    constructor(options: { command: string; args?: string[]; env?: Record<string, string> }) {
      stdioOptions.push(options);
    }
  },
}));

mock.module('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: class {
    constructor(url: URL) {
      remoteUrls.push(url);
    }
  },
}));

mock.module('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: class {
    async connect() {}
    async listTools() {
      return { tools: [] };
    }
    async close() {}
  },
}));

let McpConnectionAdapter: any;

beforeAll(async () => {
  ({ McpConnectionAdapter } = require('@/server/lilka/mcps/outbound/adapters/mcp-connection.adapter'));
});

afterEach(() => {
  stdioOptions.length = 0;
  remoteUrls.length = 0;
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
  if (ORIGINAL_SECRET === undefined) delete process.env.SECRET_FROM_PROCESS;
  else process.env.SECRET_FROM_PROCESS = ORIGINAL_SECRET;
});

describe('McpConnectionAdapter security', () => {
  it('does not inherit process.env when launching stdio MCPs', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    process.env.SECRET_FROM_PROCESS = 'do-not-copy';
    const adapter = new McpConnectionAdapter({ info: () => {}, error: () => {}, debug: () => {} } as any, new McpSecurityPolicyService());

    try {
      await adapter.connect({
        id: '00000000-0000-0000-0000-000000000001' as UUID,
        name: 'Safe stdio',
        transport: McpTransport.STDIO,
        command: 'node',
        args: ['server.js'],
        envData: { API_TOKEN: 'copy-me' },
      } as any);
    } catch (_e) {}

    expect(stdioOptions).toHaveLength(1);
    expect(stdioOptions[0].env).toEqual({ API_TOKEN: 'copy-me' });
    expect(stdioOptions[0].env?.SECRET_FROM_PROCESS).toBeUndefined();
  });

  it('rejects private remote URLs before creating HTTP transports', async () => {
    const adapter = new McpConnectionAdapter({ info: () => {}, error: () => {}, debug: () => {} } as any, new McpSecurityPolicyService());

    await expect(
      adapter.connect({
        id: '00000000-0000-0000-0000-000000000002' as UUID,
        name: 'Local remote MCP',
        transport: McpTransport.STREAMABLE_HTTP,
        url: 'https://127.0.0.1/mcp',
      } as any),
    ).rejects.toThrow('MCP remote URL host is not allowed');
    expect(remoteUrls).toHaveLength(0);
  });
});
