import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { NativeMemoryProjectionService } from './native-memory-projection.service';
import { memoryDigest, NativeMemoryStoreService, nativeMemoryScope } from './native-memory-store.service';

export interface NativeMemoryMigrationFile {
  source: string;
  path: string;
  digest: string;
  status: 'pending' | 'imported' | 'conflict';
  body: string;
}
@Injectable()
export class NativeMemoryMigrationService {
  private readonly fs = new PortableFilesystem();
  private readonly active = new Map<string, Promise<unknown>>();
  constructor(
    private readonly store: NativeMemoryStoreService,
    private readonly projection: NativeMemoryProjectionService,
  ) {}
  private roots(input: ResolveMemoryStoreInput): string[] {
    const data = resolveLilkaDataDirectory();
    const configuredRoot = input.scope.type === MemoryStoreScopeType.USER ? process.env.LILKA_MEMORY_USER_ROOT : process.env.LILKA_MEMORY_PROJECT_ROOT;
    if (configuredRoot && !isAbsolute(configuredRoot)) throw new Error('Legacy memory root must be absolute');
    const root = configuredRoot || join(data, 'memory', input.scope.type === MemoryStoreScopeType.USER ? 'users' : 'projects');
    const roots = [join(root, input.scope.id, 'ai-memory', 'wiki')];
    if (input.scope.type === MemoryStoreScopeType.PROJECT && input.project?.harnessSharingEnabled) {
      const project = input.project;
      const base = project.harnessRepositoryPath || project.portableRoot || (project.localFolderPath ? join(project.localFolderPath, '.agents') : null);
      if (base && isAbsolute(base)) roots.push(join(base, 'memories'));
      if (project.localFolderPath) roots.push(join(project.localFolderPath, '.agents', 'memories'));
    }
    return [...new Set(roots)];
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
    for (const root of this.roots(input)) {
      const metadata = await lstat(root).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!metadata) continue;
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) throw new Error('Legacy wiki root must be a real directory');
      const walk = async (relative: string): Promise<void> => {
        for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue;
          if (entry.isSymbolicLink()) throw new Error('Legacy wiki contains symbolic links');
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.isDirectory()) await walk(path);
          else if (entry.isFile() && entry.name.endsWith('.md')) {
            const body = await this.fs.readText(root, path, 1024 * 1024);
            const source = join(root, path),
              digest = memoryDigest(body);
            // Legacy root documents remain individual memories; never concatenate a wiki into the principal.
            const destination = path === 'memory.md' ? path : path.includes('/') ? path : `legacy/${path}`;
            const native = await this.store.read(input, destination);
            const completed = checkpoints.find((row: { source: string; digest: string }) => row.source === source && row.digest === digest);
            files.push({ source, path: destination, digest, body, status: completed ? 'imported' : native && native.body !== body ? 'conflict' : 'pending' });
          }
        }
      };
      await walk('');
    }
    const variants = new Map<string, Set<string>>();
    for (const file of files) {
      const set = variants.get(file.path.toLowerCase()) ?? new Set();
      set.add(file.digest);
      variants.set(file.path.toLowerCase(), set);
    }
    for (const file of files) if (file.status !== 'imported' && (variants.get(file.path.toLowerCase())?.size ?? 0) > 1) file.status = 'conflict';
    return {
      scope,
      files,
      configurationConflict: await this.principalConfiguration(input),
      conflicts: files.filter((file) => file.status === 'conflict').length,
      activated: await this.isActivated(input),
    };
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
