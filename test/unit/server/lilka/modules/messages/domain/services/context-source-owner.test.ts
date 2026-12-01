import { expect, test } from 'bun:test';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { contextSourceBudget, desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
test('source credit remains until actual SQL settles after close/abort', async () => {
  const base = desktopStreamBudget.snapshot().usedBytes,
    sql = deferred<string>(),
    entered = deferred<void>();
  const owner = new ContextSourceOwner(),
    abort = new AbortController();
  const operation = owner.hydrate(
    async () => ({ bytes: 1000, rows: 1 }),
    () => {
      entered.resolve();
      return sql.promise;
    },
    abort.signal,
  );
  await entered.promise;
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base + 5024);
  abort.abort(new Error('cancelled'));
  owner.close();
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base + 5024);
  sql.resolve('not delivered');
  await expect(operation).rejects.toThrow('cancelled');
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
});
test('different contexts share desktop ceiling and release only consumer finally', async () => {
  const base = desktopStreamBudget.snapshot().usedBytes,
    a = new ContextSourceOwner(),
    b = new ContextSourceOwner();
  let reads = 0;
  try {
    await a.hydrate(
      async () => ({ bytes: 5 * 1024 * 1024, rows: 1 }),
      async () => {
        reads++;
        return [];
      },
    );
    await expect(
      b.hydrate(
        async () => ({ bytes: 5 * 1024 * 1024, rows: 1 }),
        async () => {
          reads++;
          return [];
        },
      ),
    ).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
    expect(reads).toBe(1);
    expect(contextSourceBudget.snapshot().usedBytes).toBeGreaterThan(0);
  } finally {
    a.close();
    b.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
});
test('read rejection, invalid inventory and repeated close return credits once', async () => {
  const base = desktopStreamBudget.snapshot().usedBytes,
    owner = new ContextSourceOwner();
  let reads = 0;
  await expect(
    owner.hydrate(
      async () => ({ bytes: Infinity, rows: 1 }),
      async () => {
        reads++;
      },
    ),
  ).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
  await expect(
    owner.hydrate(
      async () => ({ bytes: 1024, rows: 1 }),
      async () => {
        throw Error('driver failure');
      },
    ),
  ).rejects.toThrow('driver failure');
  owner.close();
  owner.close();
  expect(reads).toBe(0);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
});

test('actual generator ownership wrapper holds through yield and cleans when child return throws', async () => {
  const base = desktopStreamBudget.snapshot().usedBytes;
  const usecase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
  usecase.executeForAgentOwned = async function* (_input: unknown, _agent: unknown, _parts: unknown, owner: ContextSourceOwner) {
    await owner.hydrate(
      async () => ({ bytes: 100, rows: 1 }),
      async () => ['history'],
    );
    try {
      yield { type: 'text', text: 'prefix' };
    } finally {
      expect(desktopStreamBudget.snapshot().usedBytes).toBe(base + 1424);
      // biome-ignore lint/correctness/noUnsafeFinally: fixture asserts accounting before failing the provider.
      throw Error('provider-return-failure');
    }
  };
  const stream = usecase.executeForAgent({}, {}, []);
  await stream.next();
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base + 1424);
  await expect(stream.return()).rejects.toThrow('provider-return-failure');
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
});
test('generator setup failure before legacy inner try releases source credit', async () => {
  const base = desktopStreamBudget.snapshot().usedBytes,
    usecase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
  usecase.executeForAgentOwned = async function* (_i: unknown, _a: unknown, _p: unknown, owner: ContextSourceOwner) {
    await owner.hydrate(
      async () => ({ bytes: 100, rows: 1 }),
      async () => [],
    );
    throw Error('setup-failure');
  };
  await expect(usecase.executeForAgent({}, {}, []).next()).rejects.toThrow('setup-failure');
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(base);
});
