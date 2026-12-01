import { type FSWatcher, lstatSync, realpathSync, watch } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { Injectable, InternalServerErrorException, type OnApplicationShutdown } from '@nestjs/common';
import { PathHelper } from '@/server/shared/helpers/path.helper';
import { SyncWatchContract } from '../../../../domain/filesystem-watcher/contracts/sync-watch.contract';

const IGNORED = /(^|[/\\])(\.git|node_modules|dist|build|coverage|target|\.next|\.nuxt|\.cache)([/\\]|$)/;
const GIT = /(^|[/\\])\.git([/\\]|$)/;
const DEBOUNCE_MS = 150;
interface Lease {
  root: string;
  recursive: boolean;
  room: Room;
  onChange(name: string | Buffer | null): void;
  onError(error: unknown): void;
  released: boolean;
}
interface Room {
  root: string;
  recursive: boolean;
  watcher: FSWatcher;
  leases: Set<Lease>;
  closed: boolean;
}
const within = (root: string, path: string) => {
  const name = relative(root, path);
  return !isAbsolute(name) && name !== '..' && !name.startsWith(`..${sep}`);
};

/** Native recursive streams do not perform an application-level recursive directory walk on macOS. */
@Injectable()
export class NodeFsSyncWatchAdapter extends SyncWatchContract implements OnApplicationShutdown {
  private readonly watchSource = watch;
  private readonly rooms = new Set<Room>();
  private subscriptions = 0;
  private pendingBytes = 0;
  private stopped = false;
  async *subscribe(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<string[]> {
    if (this.stopped || signal?.aborted) return;
    const root = await PathHelper.resolveCwd(folderPath);
    const recursive = options?.recursive ?? false;
    if (this.subscriptions >= 128) throw new InternalServerErrorException('WATCH_SUBSCRIPTION_CAPACITY');
    this.subscriptions++;
    let pending: Set<string> | null = new Set();
    let bytes = 0;
    let closed = false;
    let failure: unknown;
    let wake: (() => void) | undefined;
    let lease: Lease | undefined;
    const notify = () => {
      wake?.();
      wake = undefined;
    };
    const clear = () => {
      this.pendingBytes -= bytes;
      bytes = 0;
    };
    const unknown = () => {
      clear();
      pending = null;
      notify();
    };
    const stop = (error?: unknown) => {
      if (error && !failure) failure = error;
      closed = true;
      notify();
      if (lease) this.release(lease);
    };
    const changed = (filename: string | Buffer | null) => {
      if (closed) return;
      const name = filename?.toString();
      if (!name) {
        unknown();
        return;
      }
      if (IGNORED.test(name)) {
        if (GIT.test(name)) unknown();
        return;
      }
      const file = resolve(root, name);
      if (!within(root, file)) return;
      if (pending === null || pending.has(file)) {
        notify();
        return;
      }
      const cost = Buffer.byteLength(file) * 2 + 64;
      if (pending.size >= 512 || bytes + cost > 256 * 1024 || this.pendingBytes + cost > 8 * 1024 * 1024) {
        unknown();
        return;
      }
      pending.add(file);
      bytes += cost;
      this.pendingBytes += cost;
      notify();
    };
    const onAbort = () => stop();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      lease = this.acquire(root, recursive, changed, stop);
      if (signal?.aborted) stop();
      while (!closed) {
        if (pending !== null && !pending.size) {
          await new Promise<void>((resolveWake) => {
            wake = resolveWake;
          });
          continue;
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, DEBOUNCE_MS));
        if (closed) break;
        const paths = pending === null ? [] : [...pending].filter((file) => this.safeChangedPath(root, file));
        const unknownPaths = pending === null;
        clear();
        pending = new Set();
        if (unknownPaths || paths.length) yield paths;
      }
      if (failure) throw new InternalServerErrorException(failure);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (lease) this.release(lease);
      clear();
      this.subscriptions--;
    }
  }
  onApplicationShutdown() {
    this.stopped = true;
    for (const room of [...this.rooms]) this.failRoom(room, new Error('Native watch shutdown'));
  }
  resourceSnapshot() {
    return { nativeStreams: this.rooms.size, subscriptions: this.subscriptions, pendingBytes: this.pendingBytes, maxPendingBytes: 8 * 1024 * 1024 };
  }
  private acquire(root: string, recursive: boolean, onChange: Lease['onChange'], onError: Lease['onError']): Lease {
    let room = [...this.rooms].find(
      (value) => !value.closed && ((value.root === root && value.recursive === recursive) || (value.recursive && within(value.root, root))),
    );
    if (!room) {
      if (this.rooms.size >= 64) throw new InternalServerErrorException('WATCH_ROOT_CAPACITY');
      const watcher = this.watchSource(root, { recursive, persistent: true });
      room = { root, recursive, watcher, leases: new Set(), closed: false };
      this.rooms.add(room);
      const owner = room;
      watcher.on('change', (_event, name) => {
        if (owner.closed) return;
        for (const lease of owner.leases) {
          if (name === null) {
            lease.onChange(null);
            continue;
          }
          const file = resolve(owner.root, name.toString());
          if (!within(lease.root, file)) continue;
          const ownName = relative(lease.root, file);
          if (!lease.recursive && ownName.includes(sep)) continue;
          lease.onChange(ownName || null);
        }
      });
      watcher.on('error', (error) => this.failRoom(owner, error));
      // Upgrade/merge narrower streams only after the broader OS stream is installed.
      if (recursive)
        for (const previous of [...this.rooms])
          if (previous !== room && within(root, previous.root)) {
            for (const existing of previous.leases) {
              existing.room = room;
              room.leases.add(existing);
              existing.onChange(null);
            }
            previous.leases.clear();
            previous.closed = true;
            this.rooms.delete(previous);
            previous.watcher.close();
          }
    }
    const lease: Lease = { root, recursive, room, onChange, onError, released: false };
    room.leases.add(lease);
    return lease;
  }
  private release(lease: Lease) {
    if (lease.released) return;
    lease.released = true;
    const room = lease.room;
    room.leases.delete(lease);
    if (room.closed) return;
    if (!room.leases.size) {
      room.closed = true;
      this.rooms.delete(room);
      room.watcher.close();
      return;
    }
    if ([...room.leases].some((value) => value.root === room.root && value.recursive === room.recursive)) return;
    // An ancestor was released: install the remaining scopes before retiring its broader stream.
    const remaining = [...room.leases].sort((a, b) => a.root.length - b.root.length || Number(b.recursive) - Number(a.recursive));
    this.rooms.delete(room);
    room.leases.clear();
    room.closed = true;
    for (const existing of remaining) {
      try {
        const replacement = this.acquire(existing.root, existing.recursive, existing.onChange, existing.onError);
        existing.room = replacement.room;
        replacement.room.leases.delete(replacement);
        replacement.room.leases.add(existing);
        existing.onChange(null);
      } catch (error) {
        existing.onError(error);
      }
    }
    room.watcher.close();
  }
  private failRoom(room: Room, error: unknown) {
    if (room.closed) return;
    room.closed = true;
    this.rooms.delete(room);
    room.watcher.close();
    for (const lease of [...room.leases]) lease.onError(error);
    room.leases.clear();
  }
  private safeChangedPath(root: string, file: string) {
    try {
      if (lstatSync(file).isSymbolicLink()) return false;
      return within(realpathSync(root), realpathSync(file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
      // Deleted paths are relevant, but their nearest existing parent must still be inside root.
      let parent = dirname(file);
      while (within(root, parent)) {
        try {
          return within(realpathSync(root), realpathSync(parent));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
        }
        const next = dirname(parent);
        if (next === parent) break;
        parent = next;
      }
      return false;
    }
  }
}
