import { afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';

const stdioOptions: Array<{ command: string; args?: string[]; env?: Record<string, string> }> = [];
const remoteUrls: URL[] = [];
let clientCount = 0;
let clientCloseCount = 0;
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
    onclose?: () => void;
    constructor() {
      clientCount++;
    }
    async connect() {}
    async listTools() {
      return { tools: [] };
    }
    async close() {
      clientCloseCount++;
      this.onclose?.();
    }
  },
}));

let McpConnectionAdapter: any;

beforeAll(async () => {
  ({ McpConnectionAdapter } = require('@/server/lilka/mcps/outbound/adapters/mcp-connection.adapter'));
});

afterEach(() => {
  clientCount = 0;
  clientCloseCount = 0;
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
    const adapter = new McpConnectionAdapter({ info: () => {}, error: () => {}, debug: () => {} } as any, new McpSecurityPolicyService(), {
      resolve: async (mcp: any) => mcp.envData ?? {},
    });

    await adapter.connect({
      id: '00000000-0000-0000-0000-000000000001' as UUID,
      name: 'Safe stdio',
      transport: McpTransport.STDIO,
      command: 'node',
      args: ['server.js'],
      envData: { API_TOKEN: 'copy-me' },
    } as any);

    expect(stdioOptions).toHaveLength(1);
    expect(stdioOptions[0].env).toEqual({ API_TOKEN: 'copy-me' });
    expect(stdioOptions[0].env?.SECRET_FROM_PROCESS).toBeUndefined();
  });

  it('publishes a live change event when a live connection closes spontaneously', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    let published = 0;
    const liveEvents = {
      publishChanged: () => {
        published += 1;
      },
    };
    const adapter = new McpConnectionAdapter({ info() {}, error() {}, debug() {} }, new McpSecurityPolicyService(), { resolve: async () => ({}) }, liveEvents);
    const mcp = { id: '00000000-0000-4000-8000-000000000030', name: 'Runtime close', transport: McpTransport.STDIO, command: 'node', args: ['server.js'] };
    await adapter.connect(mcp);
    const client = adapter.clients.get(mcp.id);
    client.onclose();
    expect(adapter.isConnected(mcp.id)).toBe(false);
    expect(published).toBe(1);
  });

  it('clears closed sessions without letting an old close remove a new connection', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const adapter = new McpConnectionAdapter({ info() {}, error() {}, debug() {} }, new McpSecurityPolicyService(), { resolve: async () => ({}) });
    const mcp = { id: '00000000-0000-4000-8000-000000000003', name: 'Lifecycle', transport: McpTransport.STDIO, command: 'node', args: ['server.js'] };
    await adapter.connect(mcp);
    const old = adapter.clients.get(mcp.id);
    expect(adapter.isConnected(mcp.id)).toBe(true);
    old.onclose();
    expect(adapter.isConnected(mcp.id)).toBe(false);
    await adapter.connect(mcp);
    old.onclose();
    expect(adapter.isConnected(mcp.id)).toBe(true);
    await adapter.disconnect(mcp.id);
    expect(adapter.isConnected(mcp.id)).toBe(false);
  });

  it('rejects private remote URLs before creating HTTP transports', async () => {
    const adapter = new McpConnectionAdapter({ info: () => {}, error: () => {}, debug: () => {} } as any, new McpSecurityPolicyService(), {
      resolve: async (mcp: any) => mcp.envData ?? {},
    });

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

it('does not discard the MCP failure flag when unwrapping content', async () => {
  const adapter = new McpConnectionAdapter({ info() {}, error() {}, debug() {} }, new McpSecurityPolicyService(), {});
  const id = '00000000-0000-0000-0000-000000000009';
  let result: any = { isError: true, content: [{ type: 'text', text: 'Private remote error' }] };
  adapter.clients.set(id, { callTool: async () => result });
  await expect(adapter.callTool(id, 'echo', {})).rejects.toThrow('MCP tool "echo" error: Private remote error');
  result = { isError: true, content: [] };
  await expect(adapter.callTool(id, 'echo', {})).rejects.toThrow('MCP tool "echo" reported an execution error');
  result = { content: [{ type: 'text', text: 'Owned success' }] };
  expect(await adapter.callTool(id, 'echo', {})).toEqual(result.content);
});

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('MCP pending connection cancellation', () => {
  const id = '00000000-0000-4000-8000-000000000020';
  const mcp = { id, name: 'Pending fixture', transport: McpTransport.STDIO, command: 'node' };
  const createAdapter = () => new McpConnectionAdapter({ info() {}, error() {}, debug() {} }, new McpSecurityPolicyService(), { resolve: async () => ({}) });

  for (const shutdown of [false, true])
    it(`closes a client during discovery and rejects its late result (shutdown=${shutdown})`, async () => {
      process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
      const adapter = createAdapter(),
        entered = deferred(),
        release = deferred();
      adapter.listTools = async () => {
        entered.resolve();
        await release.promise;
        return [];
      };
      const result = adapter.connect(mcp).then(
        () => 'connected',
        (error: Error) => error.message,
      );
      await entered.promise;
      if (shutdown) await adapter.onApplicationShutdown();
      else await adapter.disconnect(id);
      expect(clientCloseCount).toBeGreaterThan(0);
      expect(adapter.isConnected(id)).toBe(false);
      release.resolve();
      expect(await result).toContain('cancelled');
      expect(adapter.isConnected(id)).toBe(false);
      expect(adapter.connecting.size).toBe(0);
      if (shutdown) await expect(adapter.connect(mcp)).rejects.toThrow('shutting down');
    });

  it('does not start a client when cancelled during asynchronous transport validation', async () => {
    const adapter = createAdapter(),
      release = deferred();
    adapter.createTransport = async () => {
      await release.promise;
      return {};
    };
    const result = adapter.connect(mcp).then(
      () => 'connected',
      (error: Error) => error.message,
    );
    await adapter.disconnect(id);
    release.resolve();
    expect(await result).toContain('cancelled');
    expect(clientCount).toBe(0);
    expect(adapter.isConnected(id)).toBe(false);
  });

  it('keeps the replacement attempt when the cancelled attempt finishes later', async () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    const adapter = createAdapter(),
      firstEntered = deferred(),
      firstRelease = deferred(),
      secondEntered = deferred(),
      secondRelease = deferred();
    let calls = 0;
    adapter.listTools = async () => {
      calls++;
      if (calls === 1) {
        firstEntered.resolve();
        await firstRelease.promise;
      } else {
        secondEntered.resolve();
        await secondRelease.promise;
      }
      return [];
    };
    const first = adapter.connect(mcp).then(
      () => 'connected',
      (error: Error) => error.message,
    );
    await firstEntered.promise;
    await adapter.disconnect(id);
    const second = adapter.connect(mcp);
    await secondEntered.promise;
    firstRelease.resolve();
    expect(await first).toContain('cancelled');
    const reused = adapter.connect(mcp);
    expect(calls).toBe(2);
    secondRelease.resolve();
    await Promise.all([second, reused]);
    expect(adapter.isConnected(id)).toBe(true);
    await adapter.disconnect(id);
  });
});
