import { on } from 'node:events';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { PathHelper } from '@/server/shared/helpers/path.helper';
import { SyncWatchContract } from '../../domain/contracts/sync-watch.contract';

const IGNORED_WATCH_PATHS = /(^|[/\\])(\.git|node_modules)([/\\]|$)/;

@Injectable()
export class ChokidarSyncWatchAdapter extends SyncWatchContract {
  async *subscribe(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<boolean> {
    const abortController = new AbortController();
    const stopSignal = signal ? AbortSignal.any([signal, abortController.signal]) : abortController.signal;
    const resolvedFolderPath = await PathHelper.resolveCwd(folderPath);
    const recursive = options?.recursive ?? false;

    const watcher = chokidar.watch(resolvedFolderPath, {
      ...(recursive ? {} : { depth: 0 }),
      ignored: IGNORED_WATCH_PATHS,
      ignoreInitial: true,
      persistent: true,
    });

    try {
      for await (const _ of on(watcher, 'all', { signal: stopSignal })) {
        yield true;
      }
    } catch (error) {
      if (stopSignal.aborted) return;
      throw new InternalServerErrorException(error);
    } finally {
      abortController.abort();
      await watcher.close();
    }
  }
}
