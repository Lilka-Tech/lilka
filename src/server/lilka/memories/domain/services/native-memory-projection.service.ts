import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { DOTAGENTS_LAYOUT, migrateDotAgentsPluralDirs } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { decodeNativeMemory, encodeNativeMemory } from './native-memory-document';
import {
  memoryDigest,
  NATIVE_MEMORY_MAX_DOCUMENT_BYTES,
  type NativeMemoryRecord,
  NativeMemoryStoreService,
  nativeMemoryPath,
  nativeMemoryScope,
} from './native-memory-store.service';

interface ProjectionRow {
  path: string;
  base: string | null;
  conflict: string | null;
  error: string | null;
}

export { decodeNativeMemory, encodeNativeMemory } from './native-memory-document';

function importedMetadata(database: NativeMemoryRecord | null, parsed: ReturnType<typeof decodeNativeMemory>) {
  const metadata = parsed.metadata ?? database?.metadata;
  if (!metadata) return undefined;
  if (!database || database.body !== parsed.body) return { ...metadata, validity: 'review' as const, claims: [], verifiedAt: undefined };
  if (database.metadata && (!parsed.metadata || (parsed.metadata.kind === database.metadata.kind && parsed.metadata.validity === database.metadata.validity)))
    return database.metadata;
  return { ...metadata, claims: [], verifiedAt: undefined };
}
export interface NativeMemoryProjectionStatus {
  root: string | null;
  enabled: boolean;
  pending: number;
  conflicts: { path: string; database: NativeMemoryRecord | null; file: string | null }[];
  errors: string[];
}

const DOTAGENTS_MEMORY_FILES_RESERVED_DIRS = new Set(['facts', 'domains', 'chronicles', 'work']);

@Injectable()
export class NativeMemoryProjectionService {
  private readonly fs = new PortableFilesystem();
  private readonly locks = new Map<string, Promise<unknown>>();
  constructor(private readonly store: NativeMemoryStoreService) {}
  async root(input: ResolveMemoryStoreInput): Promise<string | null> {
    nativeMemoryScope(input);
    if (input.scope.type === MemoryStoreScopeType.USER) {
      const userRoot = resolveDotAgentsUserRoot();
      await this.migrateLegacyLayout(userRoot);
      return join(userRoot, DOTAGENTS_LAYOUT.memoryDir);
    }
    if (!input.project?.harnessSharingEnabled) return null;
    // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
    const resolved = await new PortableRootResolver().resolveForProject(input.project);
    await this.migrateLegacyLayout(resolved.root);
    return join(resolved.root, DOTAGENTS_LAYOUT.memoryDir);
  }

  /**
   * DotAgents memory lives in `.agents/memories` (policy, facts, domains,
   * chronicles and work). Legacy `.agents/memory` directories are migrated
   * losslessly into `.agents/memories`, and persisted SQLite projection roots
   * are updated in place so 3-way checkpoints remain intact.
   */
  private async migrateLegacyLayout(portableRoot: string): Promise<void> {
    await migrateDotAgentsPluralDirs(portableRoot);
    await this.migrateProjectionRootRows(portableRoot);
  }

  private async migrateProjectionRootRows(portableRoot: string): Promise<void> {
    const db = this.store?.db;
    if (!db?.isInitialized) return;
    const legacyRoot = join(portableRoot, DOTAGENTS_LAYOUT.legacyMemoryDir);
    const canonicalRoot = join(portableRoot, DOTAGENTS_LAYOUT.memoryDir);
    const hasLegacyRows = await db
      .query("SELECT 1 FROM native_memory_projection WHERE root=? OR substr(root, -15) IN ('/.agents/memory', '\\.agents\\memory') LIMIT 1", [legacyRoot])
      .catch(() => [] as unknown[]);
    if (!hasLegacyRows.length) return;
    await serializeDataSourceWrite(db, async () => {
      await runSerializedTransaction(db, async (manager) => {
        await manager.query(
          'INSERT OR IGNORE INTO native_memory_projection (scope, root, path, base, conflict, error) SELECT scope, ?, path, base, conflict, error FROM native_memory_projection WHERE root=?',
          [canonicalRoot, legacyRoot],
        );
        await manager.query('DELETE FROM native_memory_projection WHERE root=?', [legacyRoot]);
        await manager.query(
          "INSERT OR IGNORE INTO native_memory_projection (scope, root, path, base, conflict, error) SELECT scope, substr(root, 1, length(root) - 6) || 'memories', path, base, conflict, error FROM native_memory_projection WHERE substr(root, -15) IN ('/.agents/memory', '\\.agents\\memory')",
        );
        await manager.query("DELETE FROM native_memory_projection WHERE substr(root, -15) IN ('/.agents/memory', '\\.agents\\memory')");
      });
    });
  }
  private async destination(input: ResolveMemoryStoreInput): Promise<{ root: string | null; enabled: boolean; error: string | null }> {
    const enabled = input.scope.type === MemoryStoreScopeType.USER || Boolean(input.project?.harnessSharingEnabled);
    try {
      return { root: await this.root(input), enabled, error: null };
    } catch (error) {
      return { root: null, enabled, error: error instanceof Error ? error.message : String(error) };
    }
  }
  async status(input: ResolveMemoryStoreInput): Promise<NativeMemoryProjectionStatus> {
    await this.store.initialize();
    const scope = nativeMemoryScope(input);
    const destination = await this.destination(input);
    const root = destination.root;
    const rows = destination.enabled
      ? await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=?', [scope, root ?? ':unresolved'])
      : [];
    const pending = await this.store.db.query('SELECT COUNT(*) AS count FROM native_memory_outbox WHERE scope=?', [scope]);
    return {
      root,
      enabled: destination.enabled,
      pending: Number(pending[0].count),
      conflicts: rows.filter((row: ProjectionRow) => row.conflict).map((row: ProjectionRow) => ({ path: row.path, ...JSON.parse(row.conflict ?? '{}') })),
      errors: [
        ...new Set([
          ...rows.filter((row: ProjectionRow) => row.error).map((row: ProjectionRow) => `${row.path}: ${row.error}`),
          ...(destination.error ? [destination.error] : []),
        ]),
      ],
    };
  }
  reconcile(input: ResolveMemoryStoreInput): Promise<NativeMemoryProjectionStatus> {
    const scope = nativeMemoryScope(input);
    const prior = this.locks.get(scope) ?? Promise.resolve();
    const result = prior
      .catch(() => undefined)
      .then(async () => {
        try {
          await this.reconcileUnlocked(input);
          const root = await this.root(input);
          if (root) await this.checkpoint(input, root, ':scan', null);
          return this.status(input);
        } catch (error) {
          await this.store.initialize();
          const destination = await this.destination(input);
          await this.checkpoint(input, destination.root ?? ':unresolved', ':scan', null, null, error instanceof Error ? error.message : String(error));
          return this.status(input);
        }
      });
    this.locks.set(scope, result);
    return result;
  }
  private async scan(root: string, scopeType?: MemoryStoreScopeType): Promise<Map<string, string>> {
    const output = new Map<string, string>(),
      cases = new Set<string>();
    const visit = async (relative: string, inReservedDir = false) => {
      const directory = relative ? join(root, relative) : root;
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error('Memory projection contains a symbolic link');
        if (entry.name.startsWith('.')) continue;
        const path = relative ? `${relative}/${entry.name}` : entry.name;
        const reserved =
          inReservedDir ||
          (!relative && scopeType === MemoryStoreScopeType.PROJECT && entry.isDirectory() && DOTAGENTS_MEMORY_FILES_RESERVED_DIRS.has(entry.name));
        if (entry.isDirectory()) await visit(path, reserved);
        else if (entry.isFile() && entry.name.endsWith('.md')) {
          try {
            nativeMemoryPath(path);
          } catch {
            continue;
          }
          let text: string;
          try {
            text = await this.fs.readText(root, path, NATIVE_MEMORY_MAX_DOCUMENT_BYTES);
          } catch (error) {
            // DotAgentsMemoryFilesService managed subtrees may hold large non-native files; never fail projection on them.
            if (reserved) continue;
            throw error;
          }
          // Inside DotAgentsMemoryFilesService managed subtrees (`facts/`, `domains/`, `chronicles/`, `work/`),
          // ignore raw YAML/plain DotAgents files and only track native-projected documents carrying the
          // `<!-- lilka-memory-v1 ` header.
          if (reserved && !text.startsWith('<!-- lilka-memory-v1 ')) continue;
          if (cases.has(path.toLowerCase())) throw new Error('Memory projection contains case collisions');
          cases.add(path.toLowerCase());
          output.set(path, text);
        }
      }
    };
    await visit('');
    return output;
  }
  private async checkpoint(
    input: ResolveMemoryStoreInput,
    root: string,
    path: string,
    base: string | null,
    conflict: string | null = null,
    error: string | null = null,
  ) {
    await serializeDataSourceWrite(this.store.db, async () => {
      const scope = nativeMemoryScope(input);
      const [current] = await this.store.db.query('SELECT base,conflict,error FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
        scope,
        root,
        path,
      ]);
      if (current && current.base === base && current.conflict === conflict && current.error === error) return;
      await runSerializedTransaction(this.store.db, (manager) =>
        manager.query(
          'INSERT INTO native_memory_projection VALUES (?,?,?,?,?,?) ON CONFLICT(scope,root,path) DO UPDATE SET base=excluded.base,conflict=excluded.conflict,error=excluded.error',
          [scope, root, path, base, conflict, error],
        ),
      );
    });
  }
  private async acknowledge(input: ResolveMemoryStoreInput, path: string, revision: number) {
    await serializeDataSourceWrite(this.store.db, async () => {
      const parameters = [nativeMemoryScope(input), path, revision];
      const [pending] = await this.store.db.query('SELECT 1 FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', parameters);
      if (!pending) return;
      await runSerializedTransaction(this.store.db, (manager) =>
        manager.query('DELETE FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', parameters),
      );
    });
  }
  private async reconcileUnlocked(input: ResolveMemoryStoreInput): Promise<NativeMemoryProjectionStatus> {
    await this.store.initialize();
    const root = await this.root(input);
    if (!root) return this.status(input);
    const rootStat = await lstat(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (rootStat?.isSymbolicLink()) throw new Error('Memory projection root is a symbolic link');
    const files = rootStat ? await this.scan(root, input.scope.type) : new Map<string, string>();
    const previous = await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=?', [nativeMemoryScope(input), root]);
    const checkpoints = new Map<string, ProjectionRow>(previous.map((row: ProjectionRow) => [row.path, row]));
    const records = new Map((await this.store.all(input)).map((row) => [row.path, row]));
    // A missing root is unavailable, never an instruction to delete the entire scope.
    const paths = [...new Set([...files.keys(), ...records.keys()])];
    const isDeletedFile = (path: string) => {
      const text = files.get(path);
      if (!text) return 0;
      try {
        return Number(decodeNativeMemory(path, text).deleted);
      } catch {
        // Defer decode error to the per-path try/catch so one corrupt file never aborts the entire scope.
        return 0;
      }
    };
    paths.sort((a, b) => isDeletedFile(b) - isDeletedFile(a));
    for (const path of paths) {
      let database = records.get(path) ?? null;
      const file = files.get(path) ?? null,
        base = checkpoints.get(path)?.base ?? null;
      try {
        const databaseText = database ? encodeNativeMemory(database) : null;
        if (file === databaseText) {
          await this.checkpoint(input, root, path, file);
          if (database) await this.acknowledge(input, path, database.revision);
          continue;
        }
        const databaseChanged = databaseText !== base;
        const fileChanged = rootStat ? file !== base : false;
        if (databaseChanged && fileChanged) {
          await this.checkpoint(input, root, path, base, JSON.stringify({ database, file }));
          continue;
        }
        if (fileChanged) {
          if (file === null) {
            if (database && !database.deleted) database = await this.store.remove(input, { path, expectedRevision: database.revision });
          } else {
            const parsed = decodeNativeMemory(path, file);
            const incomingMove = Boolean(
              parsed.id &&
                !parsed.deleted &&
                [...records.values()].some((source) => {
                  if (source.path === path || source.deleted || source.id !== parsed.id) return false;
                  const sourceFile = files.get(source.path);
                  if (!sourceFile) return false;
                  const sourceMetadata = decodeNativeMemory(source.path, sourceFile);
                  return sourceMetadata.deleted && sourceMetadata.id === parsed.id;
                }),
            );
            if (database?.deleted && !parsed.deleted && !incomingMove) {
              await this.checkpoint(input, root, path, base, JSON.stringify({ database, file }));
              continue;
            }
            if (database && parsed.id && parsed.id !== database.id && !incomingMove) throw new Error('Memory identity differs from database');
            const imported = {
              path,
              body: parsed.body,
              title: parsed.title,
              id: parsed.id,
              createdAt: parsed.createdAt,
              metadata: importedMetadata(database, parsed),
              expectedRevision: database?.revision ?? 0,
            };
            database = parsed.deleted ? await this.store.remove(input, imported) : await this.store.write(input, imported);
          }
        }
        if (database) {
          const text = encodeNativeMemory(database);
          await this.fs.writeTextAtomic(root, path, text, { expectedText: file });
          if ((await this.fs.readText(root, path)) !== text) throw new Error('Projection readback differs');
          await this.checkpoint(input, root, path, text);
          await this.acknowledge(input, path, database.revision);
        }
      } catch (error) {
        await this.checkpoint(input, root, path, base, checkpoints.get(path)?.conflict ?? null, error instanceof Error ? error.message : String(error));
      }
    }
    return this.status(input);
  }
  async forget(input: ResolveMemoryStoreInput, options: { path: string; expectedBody: string; expectedRevision?: number }): Promise<void> {
    nativeMemoryPath(options.path);
    await this.store.initialize();
    const root = await this.root(input);
    if (!root) throw new Error('Cannot confirm portable forgetting while Harness synchronization is disabled');
    const record = (await this.store.all(input)).find((item) => item.path === options.path);
    if (!record) throw new Error('Memory record not found');
    if (options.expectedRevision !== undefined && record.revision !== options.expectedRevision) throw new Error('Memory revision changed');
    const file = await this.fs.readText(root, options.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (file !== null) {
      const parsed = decodeNativeMemory(options.path, file);
      if (parsed.body !== options.expectedBody && !(record.deleted && parsed.deleted && parsed.body === ''))
        throw new Error('Portable memory changed; forgetting requires reconciliation');
    }
    const tombstone = { ...record, body: '', title: '', sourceIds: [], taskId: null, digest: memoryDigest(''), deleted: true };
    const text = encodeNativeMemory(tombstone);
    await this.fs.writeTextAtomic(root, options.path, text, { expectedText: file });
    if ((await this.fs.readText(root, options.path)) !== text) throw new Error('Portable forgetting readback failed');
    // Purge after disk readback, so a failure cannot be reported as complete forgetting.
    await this.store.purgeRecord(input, { path: options.path, expectedBody: record.body, expectedRevision: record.revision });
    await this.checkpoint(input, root, options.path, text);
    const latest = (await this.store.all(input)).find((item) => item.path === options.path);
    if (latest) await this.acknowledge(input, options.path, latest.revision);
  }
  async resolveConflict(
    input: ResolveMemoryStoreInput,
    options: { path: string; resolution: 'database' | 'file'; expectedRevision?: number },
  ): Promise<NativeMemoryProjectionStatus> {
    nativeMemoryPath(options.path);
    await this.store.initialize();
    const root = await this.root(input);
    if (!root) throw new Error('Memory projection is disabled');
    const [row] = await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
      nativeMemoryScope(input),
      root,
      options.path,
    ]);
    if (!row?.conflict) throw new Error('Memory conflict not found');
    const conflict = JSON.parse(row.conflict ?? '{}');
    const database = (await this.store.all(input)).find((r) => r.path === options.path) ?? null;
    if (options.expectedRevision !== undefined && options.expectedRevision !== (database?.revision ?? 0)) throw new Error('Memory revision changed');
    const file = await this.fs.readText(root, options.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (file !== conflict.file || JSON.stringify(database) !== JSON.stringify(conflict.database)) throw new Error('Memory conflict changed; reconcile again');
    if (options.resolution === 'file') {
      if (file === null) {
        if (database) await this.store.remove(input, { path: options.path, expectedRevision: database.revision });
      } else {
        const parsed = decodeNativeMemory(options.path, file);
        const imported = {
          path: options.path,
          body: parsed.body,
          title: parsed.title,
          id: database?.deleted && !parsed.deleted ? undefined : parsed.id,
          createdAt: parsed.createdAt,
          metadata: importedMetadata(database, parsed),
          expectedRevision: database?.revision ?? 0,
        };
        if (parsed.deleted) await this.store.remove(input, imported);
        else await this.store.write(input, imported);
      }
    }
    const current = (await this.store.all(input)).find((r) => r.path === options.path);
    if (current) {
      const text = encodeNativeMemory(current);
      await this.fs.writeTextAtomic(root, options.path, text, { expectedText: file });
      await this.checkpoint(input, root, options.path, text);
      await this.acknowledge(input, options.path, current.revision);
    }
    return this.status(input);
  }
}
