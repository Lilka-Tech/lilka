import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { McpRouter } from '@/server/lilka/mcp/inbound/routers/mcp.router';
import { createTestApp, modules } from '../setup';

let app: any;
let mcpRouter: McpRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.mcp, modules.tools]));
  mcpRouter = app.get(McpRouter);
});

afterAll(async () => {
  await app.close();
});

describe('McpRouter integration', () => {
  let mcpId: string;

  it('creates mcp through router', async () => {
    const result = await mcpRouter.createMcp({
      name: 'TestMCP',
      transport: 'stdio',
      command: 'echo "hello"',
    });
    expect(result.mcp.id).toBeDefined();
    expect(result.mcp.name).toBe('TestMCP');
    mcpId = result.mcp.id;
  });

  it('queries mcps through router', async () => {
    const mcps = await mcpRouter.queryMcps();
    expect(mcps.length).toBeGreaterThanOrEqual(1);
    expect(mcps.some((m) => m.id === mcpId)).toBe(true);
  });

  it('queries mcp by id through router', async () => {
    const found = await mcpRouter.queryMcpById({ id: mcpId });
    expect(found).not.toBeNull();
    expect(found!.id).toBe(mcpId);
  });

  it('updates mcp through router', async () => {
    const result = await mcpRouter.updateMcp({
      id: mcpId,
      name: 'UpdatedMCP',
    });
    expect(result.mcp?.name).toBe('UpdatedMCP');
  });

  it('deletes mcp through router', async () => {
    await mcpRouter.deleteMcp({ id: mcpId });
    const found = await mcpRouter.queryMcpById({ id: mcpId });
    expect(found).toBeNull();
  });
});
