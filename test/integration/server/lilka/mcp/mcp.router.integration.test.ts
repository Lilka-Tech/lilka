import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { McpRouter } from '@/server/lilka/mcps/inbound/routers/mcp.router';
import { createTestApp, modules } from '../setup';

let app: any;
let mcpRouter: McpRouter;
const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;

beforeAll(async () => {
  process.env.LILKA_MCP_STDIO_ALLOWLIST = 'echo';
  ({ app } = await createTestApp([modules.mcps, modules.tools]));
  mcpRouter = app.get(McpRouter);
});

afterAll(async () => {
  await app.close();
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
});

describe('McpRouter integration', () => {
  let mcpId: any;

  it('creates mcp through router', async () => {
    const result = await mcpRouter.createMcp({
      name: 'TestMCP',
      transport: 'stdio' as any,
      command: 'echo',
      args: ['hello'],
    });
    expect(result.id).toBeDefined();
    expect(result.name).toBe('TestMCP');
    mcpId = result.id;
  });

  it('queries mcps through router', async () => {
    const mcps = await mcpRouter.queryMcps();
    expect(mcps.length).toBeGreaterThanOrEqual(1);
    expect(mcps.some((m) => m.id === mcpId)).toBe(true);
  });

  it('queries mcp by id through router', async () => {
    const found = await mcpRouter.queryMcpById({ id: mcpId });
    expect(found.id).toBe(mcpId);
  });

  it('updates mcp through router', async () => {
    const result = await mcpRouter.updateMcp({
      id: mcpId,
      name: 'UpdatedMCP',
    });
    expect(result.name).toBe('UpdatedMCP');
  });

  it('deletes mcp through router', async () => {
    const deleted = await mcpRouter.deleteMcp({ id: mcpId });
    expect(deleted.id).toBe(mcpId);
    await expect(mcpRouter.queryMcpById({ id: mcpId })).rejects.toBeInstanceOf(NotFoundException);
  });
});
