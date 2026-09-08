import { afterEach, describe, expect, it } from 'bun:test';
import { CreateMcpSchema, McpResponseSchema } from '@/server/lilka/mcps/inbound/dtos/mcp.dto';

const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;

afterEach(() => {
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
});

describe('MCP DTOs', () => {
  it('validates CreateMcpSchema for stdio transport', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';

    const result = CreateMcpSchema.safeParse({
      name: 'Test MCP',
      transport: 'stdio' as any,
      command: 'node',
      args: ['server.js'],
    });
    expect(result.success).toBe(true);
  });

  it('validates CreateMcpSchema for streamable-http transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Remote MCP',
      transport: 'streamable-http',
      url: 'https://mcp.example.com/mcp',
    });
    expect(result.success).toBe(true);
  });

  it('normalizes legacy sse transport input', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Legacy Remote MCP',
      transport: 'sse',
      url: 'https://mcp.example.com/sse',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.transport).toBe('streamable-http');
    }
  });

  it('normalizes legacy sse transport in responses', () => {
    const result = McpResponseSchema.safeParse({
      connectionStatus: 'disconnected',
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Legacy Remote MCP',
      transport: 'sse',
      url: 'https://mcp.example.com/sse',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.transport).toBe('streamable-http');
    }
  });

  it('accepts nullable optional fields returned by TypeORM for stdio responses', () => {
    const result = McpResponseSchema.safeParse({
      connectionStatus: 'disconnected',
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Local MCP',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
      url: null,
      envData: null,
      tools: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(result.success).toBe(true);
  });

  it('rejects denied stdio commands', () => {
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';

    const result = CreateMcpSchema.safeParse({
      name: 'Shell MCP',
      transport: 'stdio',
      command: 'sh',
    });

    expect(result.success).toBe(false);
  });

  it('rejects private remote URLs', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Local MCP',
      transport: 'streamable-http',
      url: 'https://127.0.0.1/sse',
    });

    expect(result.success).toBe(false);
  });

  it('rejects invalid transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Bad',
      transport: 'invalid',
    });
    expect(result.success).toBe(false);
  });
});
