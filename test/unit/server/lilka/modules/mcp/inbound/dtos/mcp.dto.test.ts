import { afterEach, describe, expect, it } from 'bun:test';
import { CreateMcpSchema } from '@/server/lilka/mcps/inbound/dtos/mcp.dto';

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

  it('validates CreateMcpSchema for sse transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'SSE MCP',
      transport: 'sse',
      url: 'https://mcp.example.com/sse',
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
      transport: 'sse',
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
