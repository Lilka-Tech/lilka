import { createHash } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { decodeNativeMemory } from './native-memory-document';
import { NativeMemoryProjectionService } from './native-memory-projection.service';
import { memoryDigest, NativeMemoryStoreService, nativeMemoryScope } from './native-memory-store.service';

export interface NativeMemoryMigrationFile {
  source: string;
  path: string;
  digest: string;
  status: 'pending' | 'imported' | 'conflict';
  body: string;
}

function variantsByPath(files: NativeMemoryMigrationFile[]): Map<string, Set<string>> {
  const variants = new Map<string, Set<string>>();
  for (const file of files) {
    const key = file.path.toLowerCase();
    variants.set(key, (variants.get(key) ?? new Set()).add(file.digest));
  }
  return variants;
}

function matchesNative(native: { body: string } | null, path: string | undefined, body: string): boolean {
  if (!native || !path) return false;
  try {
    return decodeNativeMemory(path, body).body === native.body;
  } catch {
    return false;
  }
}
@Injectable()
export class NativeMemoryMigrationService {
  private readonly fs = new PortableFilesystem();
  private readonly active = new Map<string, Promise<unknown>>();
  constructor(
    private readonly store: NativeMemoryStoreService,
    private readonly projection: NativeMemoryProjectionService,
  ) {}
  private roots(input: ResolveMemoryStoreInput): Array<{ path: string; portable: boolean }> {
    const data = resolveLilkaDataDirectory();
    const configuredRoot = input.scope.type === MemoryStoreScopeType.USER ? process.env.LILKA_MEMORY_USER_ROOT : process.env.LILKA_MEMORY_PROJECT_ROOT;
    if (configuredRoot && !isAbsolute(configuredRoot)) throw new Error('Legacy memory root must be absolute');
    const root = configuredRoot || join(data, 'memory', input.scope.type === MemoryStoreScopeType.USER ? 'users' : 'projects');
    const byPath = new Map<string, boolean>();
    const add = (path: string, portable: boolean) => byPath.set(path, (byPath.get(path) ?? false) || portable);
    add(join(root, input.scope.id, 'ai-memory', 'wiki'), false);
    if (input.scope.type === MemoryStoreScopeType.PROJECT && input.project?.harnessSharingEnabled) {
      const project = input.project;
      const base = project.harnessRepositoryPath || project.portableRoot || (project.localFolderPath ? join(project.localFolderPath, '.agents') : null);
      if (base && isAbsolute(base)) add(join(base, DOTAGENTS_LAYOUT.legacyMemoryDir), true);
      if (project.localFolderPath) add(join(project.localFolderPath, '.agents', DOTAGENTS_LAYOUT.legacyMemoryDir), true);
    }
    return [...byPath].map(([path, portable]) => ({ path, portable }));
  }
  private async isActivated(input: ResolveMemoryStoreInput): Promise<boolean> {
    await this.store.initialize();
    return (await this.store.db.query('SELECT 1 FROM native_memory_activation WHERE scope=?', [nativeMemoryScope(input)])).length > 0;
  }
  /** Legacy per-agent opt-outs cannot be collapsed into one arbitrary global
   * toggle. Keep a visible review requirement until the scope owner chooses. */
  async principalConfiguration(input: ResolveMemoryStoreInput): Promise<{ pending: boolean; disabledAgents: { id: string; name: string }[] }> {
    await this.store.initialize();
    const scope = nativeMemoryScope(input);
    if ((await this.store.db.query('SELECT 1 FROM native_memory_settings WHERE scope=?', [scope])).length) return { pending: false, disabledAgents: [] };
    const tables = await this.store.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_entity'");
    if (!tables.length) return { pending: false, disabledAgents: [] };
    const column = input.scope.type === MemoryStoreScopeType.USER ? 'injectUserMemory' : 'injectProjectMemory';
    const columns = await this.store.db.query('PRAGMA table_info(agent_entity)');
    if (!columns.some((entry: { name: string }) => entry.name === column)) return { pending: false, disabledAgents: [] };
    const projectFilter =
      input.scope.type === MemoryStoreScopeType.PROJECT && columns.some((entry: { name: string }) => entry.name === 'scopeProjectId')
        ? ' AND (scopeProjectId IS NULL OR scopeProjectId=?)'
        : '';
    // Bundled compressor defaults govern summarization and cannot establish a
    // scope-wide end-user injection choice.
    const parameters: string[] = [CONTEXT_COMPRESSOR_AGENT_ID];
    if (projectFilter) parameters.push(input.scope.id);
    const disabledAgents = (await this.store.db.query(
      `SELECT id,name FROM agent_entity WHERE "${column}"=0 AND id<>?${projectFilter} ORDER BY name LIMIT 1000`,
      parameters,
    )) as { id: string; name: string }[];
    return { pending: disabledAgents.length > 0, disabledAgents };
  }

  async preview(input: ResolveMemoryStoreInput) {
    await this.store.initialize();
    const scope = nativeMemoryScope(input),
      files: NativeMemoryMigrationFile[] = [];
    const checkpoints = await this.store.db.query('SELECT * FROM native_memory_migration WHERE scope=?', [scope]);
    for (const rootEntry of this.roots(input)) {
      const root = rootEntry.path;
      const metadata = await lstat(root).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!metadata) continue;
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) throw new Error('Legacy wiki root must be a real directory');
      // Projection checkpoints key on the canonical root; the configured path may
      // cross a symlink (e.g. macOS tmpdir).
      const projectionRoot = rootEntry.portable ? await realpath(root) : root;
      const walk = async (relative: string): Promise<void> => {
        for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue;
          if (entry.isSymbolicLink()) throw new Error('Legacy wiki contains symbolic links');
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.isDirectory()) await walk(path);
          else if (entry.isFile() && entry.name.endsWith('.md')) {
            const file = await this.inspectFile(input, { path: root, portable: rootEntry.portable, projectionRoot }, path, checkpoints);
            if (file) files.push(file);
          }
        }
      };
      await walk('');
    }
    await this.resolveVariantConflicts(input, files);
    return {
      scope,
      files,
      configurationConflict: await this.principalConfiguration(input),
      conflicts: files.filter((file) => file.status === 'conflict').length,
      activated: await this.isActivated(input),
    };
  }
  private async inspectFile(
    input: ResolveMemoryStoreInput,
    root: { path: string; portable: boolean; projectionRoot: string },
    relativePath: string,
    checkpoints: Array<{ source: string; digest: string }>,
  ): Promise<NativeMemoryMigrationFile | null> {
    const body = await this.fs.readText(root.path, relativePath, 1024 * 1024);
    const source = join(root.path, relativePath);
    const digest = memoryDigest(body);
    // Legacy root documents remain individual memories; never concatenate a wiki into the principal.
    const destination = relativePath === 'memory.md' ? relativePath : relativePath.includes('/') ? relativePath : `legacy/${relativePath}`;
    const native = await this.store.read(input, destination);
    if (root.portable && (await this.isProjectedCopy(input, root.projectionRoot, relativePath, body, digest, destination, native))) return null;
    const completed = checkpoints.find((row) => row.source === source && row.digest === digest);
    return { source, path: destination, digest, body, status: completed ? 'imported' : native && native.body !== body ? 'conflict' : 'pending' };
  }

  /** The portable root is the projection target: stale or already-imported copies are not legacy sources. */
  private async isProjectedCopy(
    input: ResolveMemoryStoreInput,
    projectionRoot: string,
    path: string,
    body: string,
    digest: string,
    destination: string,
    native: { body: string } | null,
  ): Promise<boolean> {
    const base =
      (
        (await this.store.db.query('SELECT base FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
          nativeMemoryScope(input),
          projectionRoot,
          path,
        ])) as Array<{ base: string | null }>
      )[0]?.base ?? null;
    if (base !== null && memoryDigest(base) === digest) return true;
    if (!native) return false;
    try {
      return decodeNativeMemory(destination, body).body === native.body;
    } catch {
      // Malformed portable copy: keep it visible as a conflict.
      return false;
    }
  }

  private async resolveVariantConflicts(input: ResolveMemoryStoreInput, files: NativeMemoryMigrationFile[]): Promise<void> {
    for (const [key, digests] of variantsByPath(files)) {
      if (digests.size > 1) await this.resolveVariant(input, files, key);
    }
  }

  /**
   * Several sources map to the same memory: the variant already stored is a
   * no-op, only the genuinely different ones need a decision.
   */
  private async resolveVariant(input: ResolveMemoryStoreInput, files: NativeMemoryMigrationFile[], key: string): Promise<void> {
    const path = files.find((file) => file.path.toLowerCase() === key)?.path;
    const native = path ? await this.store.read(input, path) : null;
    for (const file of files) {
      if (file.path.toLowerCase() !== key || file.status === 'imported') continue;
      file.status = matchesNative(native, path, file.body) ? 'imported' : 'conflict';
    }
  }

  async resolve(input: ResolveMemoryStoreInput, options: { path: string; source: string; digest: string; expectedRevision?: number }) {
    const preview = await this.preview(input);
    const variants = preview.files.filter((file) => file.path.toLowerCase() === options.path.toLowerCase());
    const selected = variants.find((file) => file.source === options.source && file.digest === options.digest);
    if (!selected) throw new Error('Migration variant changed; refresh preview');
    const backupRoot = join(resolveLilkaDataDirectory(), 'memory', 'migration-backups', input.scope.type, input.scope.id);
    for (const file of variants) {
      const key = createHash('sha256').update(file.source).digest('hex');
      const backup = `${key}/${file.digest}.md`;
      const existing = await this.fs.readText(backupRoot, backup).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (existing !== null && existing !== file.body) throw new Error('Backup mismatch');
      if (existing === null) await this.fs.writeTextAtomic(backupRoot, backup, file.body, { expectedText: null });
      if ((await this.fs.readText(backupRoot, backup)) !== file.body) throw new Error('Backup readback failed');
    }
    const current = await this.store.read(input, options.path);
    if (current && options.expectedRevision === undefined) throw new Error('Expected revision required to resolve migration conflict');
    const memory = await this.store.write(input, { path: selected.path, body: selected.body, expectedRevision: options.expectedRevision ?? 0 });
    if (memory.body !== selected.body) throw new Error('Migration resolution readback failed');
    await runSerializedTransaction(this.store.db, async (manager) => {
      for (const file of variants)
        await manager.query('INSERT INTO native_memory_migration VALUES (?,?,?) ON CONFLICT(scope,source) DO UPDATE SET digest=excluded.digest', [
          preview.scope,
          file.source,
          file.digest,
        ]);
    });
    return this.preview(input);
  }
  migrate(input: ResolveMemoryStoreInput) {
    const scope = nativeMemoryScope(input);
    const previous = this.active.get(scope) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(() => this.migrateUnlocked(input));
    this.active.set(scope, operation);
    return operation;
  }
  private async migrateUnlocked(input: ResolveMemoryStoreInput) {
    const backupRoot = join(resolveLilkaDataDirectory(), 'memory', 'migration-backups', input.scope.type, input.scope.id);
    if (await this.isActivated(input))
      return { imported: 0, skipped: 0, conflicts: 0, backupRoot, projection: await this.projection.reconcile(input), activated: true };
    const preview = await this.preview(input);
    let imported = 0,
      skipped = 0;
    for (const file of preview.files) {
      if (file.status === 'imported') {
        skipped++;
        continue;
      }
      const key = createHash('sha256').update(file.source).digest('hex');
      const backup = `${key}/${file.digest}.md`;
      // Immutable content-addressed backup precedes every native write, including conflicting versions.
      const existing = await this.fs.readText(backupRoot, backup).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (existing !== null && existing !== file.body) throw new Error('Legacy backup differs from expected content');
      if (existing === null) await this.fs.writeTextAtomic(backupRoot, backup, file.body, { expectedText: null });
      if ((await this.fs.readText(backupRoot, backup)) !== file.body) throw new Error('Legacy backup readback failed');
      if (file.status === 'conflict') continue;
      const current = await this.store.read(input, file.path);
      const memory =
        current ?? (await this.store.write(input, { path: file.path, body: file.body, expectedRevision: 0, requestKey: `migration:${key}:${file.digest}` }));
      if (memory.body !== file.body) throw new Error('Native migration readback failed');
      await runSerializedTransaction(this.store.db, (manager) =>
        manager.query('INSERT INTO native_memory_migration VALUES (?,?,?) ON CONFLICT(scope,source) DO UPDATE SET digest=excluded.digest', [
          preview.scope,
          file.source,
          file.digest,
        ]),
      );
      imported++;
    }
    if (!preview.conflicts)
      await runSerializedTransaction(this.store.db, (manager) =>
        manager.query('INSERT OR IGNORE INTO native_memory_activation VALUES (?,?)', [preview.scope, new Date().toISOString()]),
      );
    const projection = preview.conflicts ? await this.projection.status(input) : await this.projection.reconcile(input);
    return { imported, skipped, conflicts: preview.conflicts, backupRoot, projection, activated: !preview.conflicts };
  }
}
