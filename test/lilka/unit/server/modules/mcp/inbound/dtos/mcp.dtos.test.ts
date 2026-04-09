import { describe, expect, it } from 'bun:test';
import { CreateMcpSchema } from '@/server/modules/lilka/mcp/inbound/dtos/mcp.dtos';

describe('MCP DTOs', () => {
  it('validates CreateMcpSchema for stdio transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Test MCP',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
    });
    expect(result.success).toBe(true);
  });

  it('validates CreateMcpSchema for sse transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'SSE MCP',
      transport: 'sse',
      url: 'http://localhost:3000/sse',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid transport', () => {
    const result = CreateMcpSchema.safeParse({
      name: 'Bad',
      transport: 'invalid',
    });
    expect(result.success).toBe(false);
  });
});
