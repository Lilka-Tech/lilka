import { describe, expect, test } from 'bun:test';
import { SyncWatchContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/sync-watch.contract';
import { SubscribeFolderChangesUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/sync-watch-folder.use-case';

async function* events(...batches: string[][]): AsyncGenerator<string[]> {
  for (const batch of batches) yield batch;
}

describe('SubscribeFolderChangesUseCase', () => {
  test('reports paths in the caller path namespace after validation canonicalizes a macOS alias', async () => {
    const watch = {
      subscribe: () => events(['/private/var/folders/e2e/project/src/main.ts']),
    } as unknown as SyncWatchContract;
    const validation = {
      validatePath: async () => '/private/var/folders/e2e/project',
    };
    const useCase = new SubscribeFolderChangesUseCase({ info() {} } as never, watch, validation as never);

    const iterator = useCase.execute('/var/folders/e2e/project');
    await expect(iterator.next()).resolves.toEqual({ done: false, value: ['/var/folders/e2e/project/src/main.ts'] });
  });

  test('preserves the empty-path sentinel used for a full client refresh', async () => {
    const watch = { subscribe: () => events([]) } as unknown as SyncWatchContract;
    const validation = { validatePath: async () => '/private/var/folders/e2e/project' };
    const useCase = new SubscribeFolderChangesUseCase({ info() {} } as never, watch, validation as never);

    const iterator = useCase.execute('/var/folders/e2e/project');
    await expect(iterator.next()).resolves.toEqual({ done: false, value: [] });
  });
});
