import { type FSWatcher, watch } from 'node:fs';
import { join } from 'node:path';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { PathHelper } from '@/server/shared/helpers/path.helper';
import { SyncWatchContract } from '../../domain/contracts/sync-watch.contract';

const IGNORED_WATCH_PATHS = /(^|[/\\])(\.git|node_modules)([/\\]|$)/;
const GIT_WATCH_PATH = /(^|[/\\])\.git([/\\]|$)/;
const CHANGE_DEBOUNCE_MS = 150;

/**
 * Watches a folder using Node's native recursive `fs.watch`. On macOS/Windows this
 * is backed by a single OS-level stream (FSEvents/ReadDirectoryChangesW), so it keeps
 * a constant, tiny file-descriptor footprint regardless of tree size. This avoids the
 * `EMFILE: too many open files` failures that chokidar caused by opening one descriptor
 * per directory when watching large multi-repo workspaces recursively.
 */
@Injectable()
export class NodeFsSyncWatchAdapter extends SyncWatchContract {
  async *subscribe(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<string[]> {
    const recursive = options?.recursive ?? false;
    const resolvedFolderPath = await PathHelper.resolveCwd(folderPath);

    // `null` (unknown) means at least one event in this window omitted the filename
    // (platform-dependent) and the batch must be reported as "unknown, refresh everything".
    let pendingChangedPaths: Set<string> | null = new Set();
    let closed = false;
    let failure: unknown;
    let wake: (() => void) | null = null;

    const signalWake = () => {
      wake?.();
      wake = null;
    };
    const hasPendingChange = () => pendingChangedPaths === null || pendingChangedPaths.size > 0;
    const queueChange = (filename: string | Buffer | null) => {
      const name = filename?.toString();
      if (name && IGNORED_WATCH_PATHS.test(name)) {
        // Git internals are deliberately absent from the explorer, but their
        // mutations change repository decorations. Emit the unknown-path
        // sentinel so Code refreshes Git status without exposing `.git`.
        if (GIT_WATCH_PATH.test(name)) {
          pendingChangedPaths = null;
          signalWake();
        }
        return;
      }

      if (!name) {
        pendingChangedPaths = null;
      } else if (pendingChangedPaths !== null) {
        pendingChangedPaths.add(join(resolvedFolderPath, name));
      }

      signalWake();
    };
    const stop = (error?: unknown) => {
      if (error && !failure) failure = error;
      closed = true;
      signalWake();
    };

    const onAbort = () => stop();
    if (signal) {
      if (signal.aborted) return;
      signal.addEventListener('abort', onAbort, { once: true });
    }

    let watcher: FSWatcher;
    try {
      watcher = watch(resolvedFolderPath, { recursive, persistent: true });
    } catch (error) {
      signal?.removeEventListener('abort', onAbort);
      throw new InternalServerErrorException(error);
    }

    watcher.on('change', (_event, filename) => queueChange(filename));
    // A watch-level error (e.g. the folder was removed) must not crash the process or
    // trigger a resubscribe storm; end the stream gracefully instead.
    watcher.on('error', (error) => stop(error));

    try {
      while (!closed) {
        if (!hasPendingChange()) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          continue;
        }

        // Coalesce bursts (e.g. git checkout touching many files) into a single signal.
        await this.debounce();
        if (closed) break;
        const changedPaths = pendingChangedPaths === null ? [] : Array.from(pendingChangedPaths);
        pendingChangedPaths = new Set();
        yield changedPaths;
      }

      if (failure) throw new InternalServerErrorException(failure);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      watcher.close();
    }
  }

  private debounce(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, CHANGE_DEBOUNCE_MS));
  }
}
