import { randomUUID } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import { lstat, mkdir, open, opendir, readFile, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const processNonce = randomUUID();
type Owner = { pid: number; nonce: string };
type Manifest = { version: 1; kind: 'lilka-conversation-export'; owner: Owner; nonce: string };
type Options = {
  owner?: Owner;
  ownerAlive?: (pid: number, nonce: string) => boolean | Promise<boolean>;
  requestBytes?: number;
  globalBytes?: number;
  maxDirectories?: number;
};
export type OwnedExportSpool = { path: string; write(line: string, signal?: AbortSignal): Promise<void>; finish(): Promise<void>; cleanup(): Promise<void> };
/** Private per-request spool plus a shared quota. Unknown files, ownership and symlinks fail closed. */
export class OwnedExportSpoolManager {
  private readonly owner: Owner;
  private readonly active = new Set<string>();
  private used = 0;
  private directories = 0;
  private initialized = false;
  private lockPending = 0;
  private cleanupFailed = false;
  private serial: Promise<void> = Promise.resolve();
  constructor(
    readonly root: string,
    private options: Options = {},
  ) {
    this.owner = options.owner ?? { pid: process.pid, nonce: processNonce };
  }
  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    if (this.lockPending >= 8) throw new Error('EXPORT_SPOOL_LOCK_CAPACITY');
    this.lockPending++;
    const previous = this.serial;
    let release!: () => void;
    this.serial = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      this.lockPending--;
      release();
    }
  }
  snapshot() {
    return {
      usedBytes: this.used,
      active: this.active.size,
      cleanupRequired: this.cleanupFailed,
      directories: this.directories,
      globalBytes: this.options.globalBytes ?? 512 * 1024 * 1024,
    };
  }
  private async alive(owner: Owner) {
    if (this.options.ownerAlive) return this.options.ownerAlive(owner.pid, owner.nonce);
    try {
      process.kill(owner.pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ESRCH';
    }
  }
  private async inspect(directory: string, name: string): Promise<{ manifest: Manifest; bytes: number }> {
    const stat = await lstat(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory() || (typeof process.getuid === 'function' && stat.uid !== process.getuid()))
      throw new Error('EXPORT_SPOOL_OWNERSHIP_INVALID');
    const allowed = new Set(['owner.json', 'rows.ndjson']);
    let bytes = 0;
    for await (const entry of await opendir(directory)) {
      if (!allowed.delete(entry.name)) throw new Error('EXPORT_SPOOL_UNKNOWN_FILE');
      const child = await lstat(path.join(directory, entry.name));
      if (
        child.isSymbolicLink() ||
        !child.isFile() ||
        (process.platform !== 'win32' && (child.mode & 0o077) !== 0) ||
        (typeof process.getuid === 'function' && child.uid !== process.getuid())
      )
        throw new Error('EXPORT_SPOOL_SYMLINK_OR_OWNER');
      bytes += child.size;
      if (entry.name === 'owner.json' && child.size > 1024) throw new Error('EXPORT_SPOOL_MANIFEST_INVALID');
    }
    if (allowed.has('owner.json')) throw new Error('EXPORT_SPOOL_INCOMPLETE');
    const manifest = JSON.parse(await readFile(path.join(directory, 'owner.json'), 'utf8')) as Manifest;
    if (
      manifest.version !== 1 ||
      manifest.kind !== 'lilka-conversation-export' ||
      !UUID.test(manifest.nonce) ||
      name !== `export-${manifest.nonce}` ||
      !Number.isSafeInteger(manifest.owner?.pid) ||
      manifest.owner.pid < 1 ||
      !UUID.test(manifest.owner?.nonce)
    )
      throw new Error('EXPORT_SPOOL_MANIFEST_INVALID');
    return { manifest, bytes };
  }
  private async remove(directory: string) {
    try {
      await unlink(path.join(directory, 'rows.ndjson'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await unlink(path.join(directory, 'owner.json'));
    await rmdir(directory);
  }
  private async initialize() {
    if (this.initialized) return;
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const root = await lstat(this.root);
    if (
      root.isSymbolicLink() ||
      !root.isDirectory() ||
      (process.platform !== 'win32' && (root.mode & 0o077) !== 0) ||
      (typeof process.getuid === 'function' && root.uid !== process.getuid())
    )
      throw new Error('EXPORT_SPOOL_ROOT_INVALID');
    let used = 0,
      count = 0,
      retainedDirectories = 0;
    for await (const entry of await opendir(this.root)) {
      if (++count > (this.options.maxDirectories ?? 512)) throw new Error('EXPORT_SPOOL_DIRECTORY_CAPACITY');
      if (!/^export-/.test(entry.name)) throw new Error('EXPORT_SPOOL_UNKNOWN_DIRECTORY');
      const directory = path.join(this.root, entry.name);
      const inspected = await this.inspect(directory, entry.name);
      if (!this.active.has(directory)) {
        const alive = await this.alive(inspected.manifest.owner);
        if (!alive) {
          await this.remove(directory);
          continue;
        }
        if (inspected.manifest.owner.pid !== this.owner.pid || inspected.manifest.owner.nonce !== this.owner.nonce)
          throw new Error('EXPORT_SPOOL_OTHER_OWNER_ACTIVE');
      }
      used += inspected.bytes;
      retainedDirectories++;
    }
    this.used = used;
    this.directories = retainedDirectories;
    this.initialized = true;
  }
  async create(signal?: AbortSignal): Promise<OwnedExportSpool> {
    signal?.throwIfAborted();
    return this.locked(async () => {
      if (this.cleanupFailed) throw new Error('EXPORT_SPOOL_CLEANUP_REQUIRED');
      await this.initialize();
      signal?.throwIfAborted();
      if (this.directories >= (this.options.maxDirectories ?? 512)) throw new Error('EXPORT_SPOOL_DIRECTORY_CAPACITY');
      const nonce = randomUUID(),
        directory = path.join(this.root, `export-${nonce}`),
        spoolPath = path.join(directory, 'rows.ndjson');
      const manifest: Manifest = { version: 1, kind: 'lilka-conversation-export', owner: this.owner, nonce };
      const manifestText = JSON.stringify(manifest);
      const overhead = Buffer.byteLength(manifestText);
      if (overhead > this.snapshot().globalBytes - this.used) throw new Error('EXPORT_SPOOL_GLOBAL_CAPACITY');
      this.used += overhead;
      let handle: FileHandle | undefined;
      let ownerHandle: FileHandle | undefined;
      let created = false;
      try {
        await mkdir(directory, { mode: 0o700 });
        created = true;
        ownerHandle = await open(path.join(directory, 'owner.json'), 'wx', 0o600);
        try {
          await ownerHandle.writeFile(manifestText);
        } finally {
          await ownerHandle.close();
          ownerHandle = undefined;
        }
        handle = await open(spoolPath, 'wx', 0o600);
      } catch (error) {
        if (!created) {
          this.used -= overhead;
          throw error;
        }
        try {
          if (ownerHandle) await ownerHandle.close();
          if (handle) await handle.close();
          for (const name of ['rows.ndjson', 'owner.json']) {
            try {
              const file = path.join(directory, name);
              const stat = await lstat(file);
              if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('EXPORT_SPOOL_CLEANUP_OWNERSHIP');
              await unlink(file);
            } catch (cleanupError) {
              if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') throw cleanupError;
            }
          }
          await rmdir(directory);
          this.used -= overhead;
        } catch (cleanupError) {
          this.cleanupFailed = true;
          this.initialized = false;
          throw new AggregateError([error, cleanupError], 'EXPORT_SPOOL_CREATE_CLEANUP_FAILED');
        }
        throw error;
      }
      this.active.add(directory);
      this.directories++;
      let bytes = 0,
        closed = false,
        cleaned = false;
      let closing: Promise<void> | undefined, cleaning: Promise<void> | undefined;
      const finish = () =>
        (closing ??= (async () => {
          closed = true;
          await handle!.close();
        })());
      return {
        path: spoolPath,
        write: async (line, writeSignal) => {
          writeSignal?.throwIfAborted();
          if (closed || cleaned) throw new Error('EXPORT_SPOOL_CLOSED');
          const amount = Buffer.byteLength(line);
          if (amount > (this.options.requestBytes ?? 128 * 1024 * 1024) - bytes) throw new Error('EXPORT_SPOOL_CAPACITY');
          if (amount > this.snapshot().globalBytes - this.used) throw new Error('EXPORT_SPOOL_GLOBAL_CAPACITY');
          // Reserve before asynchronous writes, including concurrent exports and failed partial writes.
          this.used += amount;
          bytes += amount;
          await handle!.writeFile(line);
          writeSignal?.throwIfAborted();
        },
        finish,
        cleanup: () =>
          (cleaning ??= (async () => {
            if (cleaned) return;
            await finish();
            await this.locked(async () => {
              await this.inspect(directory, path.basename(directory));
              await this.remove(directory);
              cleaned = true;
              this.active.delete(directory);
              this.directories--;
              this.used -= bytes + overhead;
            });
          })().catch((error) => {
            this.cleanupFailed = true;
            this.initialized = false;
            throw error;
          })),
      };
    });
  }
}
const managers = new Map<string, OwnedExportSpoolManager>();
export function exportSpoolManager(root: string) {
  const key = path.resolve(root);
  let manager = managers.get(key);
  if (!manager) {
    manager = new OwnedExportSpoolManager(key);
    managers.set(key, manager);
  }
  return manager;
}
