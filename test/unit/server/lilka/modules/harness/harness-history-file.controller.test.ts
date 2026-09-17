import { describe, expect, it, mock } from 'bun:test';
import { Readable } from 'node:stream';
import { HarnessHistoryFileController } from '@/server/lilka/harness/inbound/controllers/harness-history-file.controller';

describe('HarnessHistoryFileController', () => {
  it('publishes integrity inventory and streams one verified history file', async () => {
    const routes = new Map<string, (request: any, reply: any) => Promise<unknown>>();
    const server = {
      get: mock((path: string, handler: (request: any, reply: any) => Promise<unknown>) => routes.set(path, handler)),
    };
    const entry = {
      path: 'conversations/c/messages.ndjson',
      bytes: 6,
      digest: `sha256:${'a'.repeat(64)}`,
    };
    const bundles = {
      projectHistoryInventory: mock(async () => [entry]),
      streamProjectHistoryFile: mock(async () => ({
        entry,
        stream: Readable.from(['line\n']),
      })),
    };
    new HarnessHistoryFileController(
      { httpAdapter: { getInstance: () => server } } as never,
      bundles as never,
      { token: 'secret-token' } as never,
    ).onModuleInit();
    const projectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const inventoryReply = reply();
    await routes.get('/api/harness/:projectId/history')?.({ params: { projectId }, headers: { 'x-lilka-history-token': 'secret-token' } }, inventoryReply);
    expect(inventoryReply.send).toHaveBeenCalledWith({
      schemaVersion: 1,
      files: [entry],
    });
    const fileReply = reply();
    await routes.get('/api/harness/:projectId/history/file')?.(
      { params: { projectId }, query: { path: entry.path }, headers: { 'x-lilka-history-token': 'secret-token' } },
      fileReply,
    );
    expect(fileReply.header).toHaveBeenCalledWith('etag', `"${entry.digest}"`);
    expect(bundles.streamProjectHistoryFile).toHaveBeenCalledWith(projectId, entry.path);
  });

  it('rejects missing, invalid, and browser-origin credentials before inventory access', async () => {
    const routes = new Map<string, (request: any, reply: any) => Promise<unknown>>();
    const server = { get: (_path: string, handler: (request: any, reply: any) => Promise<unknown>) => routes.set(_path, handler) };
    const bundles = { projectHistoryInventory: mock(async () => []) };
    new HarnessHistoryFileController(
      { httpAdapter: { getInstance: () => server } } as never,
      bundles as never,
      { token: 'secret-token' } as never,
    ).onModuleInit();
    const handler = routes.get('/api/harness/:projectId/history')!;
    for (const headers of [{}, { 'x-lilka-history-token': 'wrong-token' }, { 'x-lilka-history-token': 'secret-token', origin: 'file://' }]) {
      const response = reply();
      await handler({ params: { projectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, headers }, response);
      expect(response.status).toHaveBeenCalledWith(401);
    }
    expect(bundles.projectHistoryInventory).not.toHaveBeenCalled();
  });
});

function reply() {
  const result: any = {
    status: mock(() => result),
    header: mock(() => result),
    send: mock(() => result),
  };
  return result;
}
