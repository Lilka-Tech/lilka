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

  it('streams metadata snapshots without tool schemas and updates them after changes', async () => {
    const abort = new AbortController();
    const stream = mcpRouter.subscribeMcpCatalog({ signal: abort.signal } as any);
    const first = await stream.next();
    expect(first.value).toEqual(await mcpRouter.queryMcpCatalog());
    expect((first.value as any[]).find((row) => row.id === mcpId)).toMatchObject({ toolCount: 0, connectionStatus: 'disconnected' });
    expect((first.value as any[])[0]).not.toHaveProperty('tools');
    expect((first.value as any[])[0]).not.toHaveProperty('envData');
    const pending = stream.next();
    await mcpRouter.updateMcp({ id: mcpId, args: ['inventory-update'] });
    expect((await pending).done).toBe(false);
    abort.abort();
    await stream.return?.(undefined);
  });

  it('queries mcp by id through router', async () => {
    const found = await mcpRouter.queryMcpById({ id: mcpId });
    expect(found.id).toBe(mcpId);
  });

  it('updates mcp through router', async () => {
    const result = await mcpRouter.updateMcp({
      id: mcpId,
      name: 'UpdatedMCP',
      args: ['updated'],
    });
    expect(result.name).toBe('UpdatedMCP');
    expect(result.args).toEqual(['updated']);
    const found = await mcpRouter.queryMcpById({ id: mcpId });
    expect(found.args).toEqual(['updated']);
  });

  it('deletes mcp through router', async () => {
    const deleted = await mcpRouter.deleteMcp({ id: mcpId });
    expect(deleted.id).toBe(mcpId);
    await expect(mcpRouter.queryMcpById({ id: mcpId })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('emits an initial snapshot then re-emits the full list after a mutation', async () => {
    const abortController = new AbortController();
    const subscription = mcpRouter.subscribeMcps({ signal: abortController.signal } as any);

    const snapshot = await subscription.next();
    expect(snapshot.done).toBe(false);
    expect(Array.isArray(snapshot.value)).toBe(true);
    const snapshotCount = (snapshot.value as unknown[]).length;

    // A mutation publishes a change signal, which the subscription turns into a
    // fresh full-list emission with connectionStatus for each MCP.
    const nextEvent = subscription.next();
    const created = await mcpRouter.createMcp({
      name: 'SubscriptionMCP',
      transport: 'stdio' as any,
      command: 'echo',
      args: ['live'],
    });
    const update = await nextEvent;

    expect(update.done).toBe(false);
    const list = update.value as Array<{ id: string; connectionStatus: string }>;
    expect(list.length).toBe(snapshotCount + 1);
    const createdEntry = list.find((mcp) => mcp.id === created.id);
    expect(createdEntry).toBeDefined();
    expect(createdEntry?.connectionStatus).toBe('disconnected');

    abortController.abort();
    await subscription.return?.(undefined);
    await mcpRouter.deleteMcp({ id: created.id });
  });
});
