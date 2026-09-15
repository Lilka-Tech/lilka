import { describe, expect, it } from 'bun:test';
import { McpLiveEventService } from '@/server/lilka/mcps/domain/services/mcp-live-event.service';
import { McpRouter } from '@/server/lilka/mcps/inbound/routers/mcp.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('McpRouter', () => {
  it('delegates queryMcps to use-case', async () => {
    const mcps = [
      {
        id: '1',
        name: 'Test',
        transport: 'stdio' as any,
        createdAt: new Date(),
        updatedAt: new Date(),
        tools: [],
      },
    ] as any[];

    let connected = false;
    const router = new McpRouter(
      createPinoLoggerMock() as any,
      { execute: async () => mcps } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { execute: async () => mcps[0] } as any,
      { isConnected: () => connected } as any,
      new McpLiveEventService(),
    );

    const result = await router.queryMcps();
    expect(result).toEqual(mcps.map((mcp) => ({ ...mcp, connectionStatus: 'disconnected' })));
    connected = true;
    expect((await router.queryMcps())[0]).toMatchObject({ tools: [], connectionStatus: 'connected' });
    connected = false;
    mcps[0].tools = [{ id: 'cached', name: 'cached' }];
    expect(await router.queryMcpById({ id: '1' as any })).toMatchObject({ connectionStatus: 'disconnected' });
  });

  it('publishes a live change event after each successful mutation', async () => {
    const mcp = { id: '1', name: 'Test', transport: 'stdio' as any, createdAt: new Date(), updatedAt: new Date(), tools: [] } as any;
    const liveEvents = new McpLiveEventService();
    let published = 0;
    const originalPublish = liveEvents.publishChanged.bind(liveEvents);
    liveEvents.publishChanged = () => {
      published += 1;
      originalPublish();
    };

    const router = new McpRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [mcp] } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { isConnected: () => false } as any,
      liveEvents,
    );

    await router.createMcp({ name: 'Test', transport: 'stdio' } as any);
    await router.updateMcp({ id: '1' } as any);
    await router.deleteMcp({ id: '1' } as any);
    await router.connectMcp({ id: '1' } as any);
    await router.disconnectMcp({ id: '1' } as any);

    expect(published).toBe(5);
  });

  it('emits a snapshot then re-emits the list on a change signal', async () => {
    const mcp = { id: '1', name: 'Test', transport: 'stdio' as any, createdAt: new Date(), updatedAt: new Date(), tools: [] } as any;
    const liveEvents = new McpLiveEventService();
    let connected = false;
    const router = new McpRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [mcp] } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { execute: async () => mcp } as any,
      { isConnected: () => connected } as any,
      liveEvents,
    );

    const controller = new AbortController();
    const iterator = router.subscribeMcps({ signal: controller.signal } as any)[Symbol.asyncIterator]();

    const snapshot = await iterator.next();
    expect(snapshot.value[0]).toMatchObject({ id: '1', connectionStatus: 'disconnected' });

    connected = true;
    setTimeout(() => liveEvents.publishChanged(), 10);
    const update = await iterator.next();
    expect(update.value[0]).toMatchObject({ id: '1', connectionStatus: 'connected' });

    controller.abort();
    await iterator.return?.();
  });
});
