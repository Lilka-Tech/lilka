import { on } from 'node:events';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { SyncWatchContract } from '../../domain/contracts/sync-watch.contract';

@Injectable()
export class ChokidarSyncWatchAdapter extends SyncWatchContract {
  async *subscribe(folderPath: string, signal?: AbortSignal): AsyncGenerator<boolean> {
    const abortController = new AbortController();
    const stopSignal = signal
      ? AbortSignal.any([signal, abortController.signal])
      : abortController.signal;

    const watcher = chokidar.watch(folderPath, {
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
