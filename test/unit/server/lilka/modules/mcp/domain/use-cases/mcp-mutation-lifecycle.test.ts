import { describe, expect, it } from 'bun:test';
import { McpLifecycleCoordinator } from '@/server/lilka/mcps/domain/services/mcp-lifecycle-coordinator.service';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { DeleteMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/delete-mcp.use-case';
import { DisconnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/disconnect-mcp.use-case';
import { UpdateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/update-mcp.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const id = '00000000-0000-4000-8000-000000000208' as UUID;
const logger = { info() {} } as any;
function fixture() {
  let current: any = { id, name: 'Original', transport: 'stdio', command: 'node', tools: [{ name: 'original_echo', sourceName: 'echo' }] };
  let failure = '';
  let disconnects = 0;
  let publications = 0;
  const lifecycle = new McpLifecycleCoordinator();
  const repository = {
    findById: async () => {
      if (!current) throw new Error('not found');
      return structuredClone(current);
    },
    findAll: async () => (current ? [structuredClone(current)] : []),
    update: async (_id: string, data: object) => {
      if (failure === 'update') throw new Error('SQL update failed');
      current = { ...current, ...data };
      return structuredClone(current);
    },
    delete: async () => {
      if (failure === 'delete') throw new Error('SQL delete failed');
      const old = current;
      current = null;
      return old;
    },
  };
  const tools = {
    deleteByMcpId: async () => {
      if (failure === 'clear') throw new Error('SQL clear failed');
      current.tools = [];
    },
    replaceForMcp: async (_mcp: unknown, discovered: unknown[]) => {
      if (failure === 'publish') throw new Error('SQL publish failed');
      publications++;
      current.tools = discovered;
      return discovered;
    },
  };
  const connection = {
    isConnected: () => true,
    disconnect: async () => {
      disconnects++;
    },
    connect: async () => [] as unknown[],
  };
  return {
    get current() {
      return current;
    },
    get disconnects() {
      return disconnects;
    },
    get publications() {
      return publications;
    },
    fail: (value: string) => {
      failure = value;
    },
    connection,
    update: new UpdateMcpUseCase(
      logger,
      repository as any,
      connection as any,
      { validateConfigWithResolvedHost: async (value: unknown) => value } as any,
      lifecycle,
    ),
    remove: new DeleteMcpUseCase(logger, repository as any, connection as any, lifecycle),
    disconnect: new DisconnectMcpUseCase(logger, repository as any, tools as any, connection as any, lifecycle),
    connect: new ConnectMcpUseCase(logger, repository as any, tools as any, connection as any, lifecycle),
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('MCP storage and runtime mutation coordination', () => {
  for (const operation of ['update', 'delete', 'clear'])
    it(`does not disconnect or lose tools when ${operation} fails in storage`, async () => {
      const f = fixture(),
        before = structuredClone(f.current);
      f.fail(operation);
      const operationResult =
        operation === 'update' ? f.update.execute(id, { name: 'Renamed' }) : operation === 'delete' ? f.remove.execute(id) : f.disconnect.execute(id);
      await expect(operationResult).rejects.toThrow('SQL');
      expect(f.disconnects).toBe(0);
      expect(f.current).toEqual(before);
    });

  for (const operation of ['update', 'delete', 'disconnect'])
    it(`rejects an obsolete discovery result after successful ${operation}`, async () => {
      const f = fixture(),
        entered = deferred(),
        release = deferred();
      f.connection.connect = async () => {
        entered.resolve();
        await release.promise;
        return [{ name: 'stale_echo' }];
      };
      const pending = f.connect.execute(id).then(
        () => null,
        (error) => error,
      );
      await entered.promise;
      if (operation === 'update') await f.update.execute(id, { name: 'Renamed' });
      else if (operation === 'delete') await f.remove.execute(id);
      else await f.disconnect.execute(id);
      release.resolve();
      expect((await pending).message).toContain('cancelled');
      expect(f.publications).toBe(0);
      expect(f.current?.tools ?? []).toEqual([]);
    });

  it('lets an existing pending connection finish when a concurrent update is rejected by storage', async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    f.connection.connect = async () => {
      entered.resolve();
      await release.promise;
      return [{ name: 'valid_echo' }];
    };
    const pending = f.connect.execute(id);
    await entered.promise;
    f.fail('update');
    await expect(f.update.execute(id, { name: 'Renamed' })).rejects.toThrow('SQL');
    release.resolve();
    expect((await pending).name).toBe('Original');
    expect(f.publications).toBe(1);
    expect(f.current.tools).toEqual([{ name: 'valid_echo' }]);
  });

  it('does not let an obsolete attempt close a newer successful connection', async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    let calls = 0;
    f.connection.connect = async () => {
      if (++calls === 1) {
        entered.resolve();
        await release.promise;
        return [{ name: 'stale' }];
      }
      return [{ name: 'current' }];
    };
    const old = f.connect.execute(id).then(
      () => null,
      (error) => error,
    );
    await entered.promise;
    await f.update.execute(id, { name: 'Renamed' });
    await f.connect.execute(id);
    const disconnects = f.disconnects;
    release.resolve();
    expect((await old).message).toContain('cancelled');
    expect(f.disconnects).toBe(disconnects);
    expect(f.current.tools).toEqual([{ name: 'current' }]);
    expect(f.publications).toBe(1);
  });

  it('closes a newly connected client if publishing its tools fails', async () => {
    const f = fixture();
    f.fail('publish');
    await expect(f.connect.execute(id)).rejects.toThrow('SQL publish');
    expect(f.disconnects).toBe(2);
    expect(f.publications).toBe(0);
  });
});
