import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MEMORY_ENGINE_PORTABLE_PATH, MemoryRecordMetadataSchema } from '../memory-engine.types';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import {
  memoryDigest,
  NATIVE_MEMORY_MAX_BODY_BYTES,
  NATIVE_MEMORY_MAX_DOCUMENT_BYTES,
  NATIVE_MEMORY_MAX_TITLE_LENGTH,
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
const prefix = '<!-- lilka-memory-v1 ';
export function encodeNativeMemory(record: NativeMemoryRecord): string {
  return `${prefix}${JSON.stringify({ id: record.id, title: record.title, deleted: record.deleted, createdAt: record.createdAt, ...(record.metadata ? { metadata: { kind: record.metadata.kind, validity: record.metadata.validity, claims: [], ...(record.metadata.verifiedAt ? { verifiedAt: record.metadata.verifiedAt } : {}) } } : {}) }).replaceAll('--', '\\u002d\\u002d')} -->\n${record.body}`;
}
export function decodeNativeMemory(path: string, text: string) {
  nativeMemoryPath(path);
  if (Buffer.byteLength(text) > NATIVE_MEMORY_MAX_DOCUMENT_BYTES || text.includes('\0')) throw new Error('Invalid memory document');
  if (!text.startsWith(prefix)) {
    if (Buffer.byteLength(text) > NATIVE_MEMORY_MAX_BODY_BYTES) throw new Error('Oversized memory body');
    return {
      body: text,
      title: path.split('/').at(-1)?.slice(0, NATIVE_MEMORY_MAX_TITLE_LENGTH) ?? path,
      deleted: false,
      id: undefined as string | undefined,
      createdAt: undefined as string | undefined,
    };
  }
  const end = text.indexOf(' -->\n');
  if (end < 0) throw new Error('Malformed memory metadata');
  if (end > 8192) throw new Error('Oversized memory metadata');
  const metadata = JSON.parse(text.slice(prefix.length, end));
  if (
    typeof metadata.id !== 'string' ||
    metadata.id.length > 128 ||
    !/^[a-zA-Z0-9_-]+$/.test(metadata.id) ||
    typeof metadata.title !== 'string' ||
    typeof metadata.deleted !== 'boolean'
  )
    throw new Error('Invalid memory metadata');
  if (
    Buffer.byteLength(text.slice(end + 5)) > NATIVE_MEMORY_MAX_BODY_BYTES ||
    metadata.title.length > NATIVE_MEMORY_MAX_TITLE_LENGTH ||
    metadata.title.includes('\0')
  )
    throw new Error('Oversized memory body or title');
  const portableMetadata = metadata.metadata ? MemoryRecordMetadataSchema.parse(metadata.metadata) : undefined;
  if (
    portableMetadata &&
    (portableMetadata.claims.length > 0 || Object.keys(metadata.metadata).some((key) => !['kind', 'validity', 'claims', 'verifiedAt'].includes(key)))
  )
    throw new Error('Portable memory metadata cannot authorize private evidence or resource links');
  return {
    metadata: portableMetadata,
    body: text.slice(end + 5),
    title: metadata.title as string,
    deleted: metadata.deleted as boolean,
    id: metadata.id as string,
    createdAt:
      typeof metadata.createdAt === 'string' && metadata.createdAt.length <= 64 && !Number.isNaN(Date.parse(metadata.createdAt))
        ? metadata.createdAt
        : undefined,
  };
}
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
@Injectable()
export class NativeMemoryProjectionService {
  private readonly fs = new PortableFilesystem();
  private readonly locks = new Map<string, Promise<unknown>>();
  constructor(
    private readonly store: NativeMemoryStoreService,
    @Optional() private readonly engines?: MemoryEngineStoreService,
  ) {}
  async root(input: ResolveMemoryStoreInput): Promise<string | null> {
    nativeMemoryScope(input);
    if (input.scope.type === MemoryStoreScopeType.USER) return join(resolveLilkaDataDirectory(), 'memory', 'users', input.scope.id);
    if (!input.project?.harnessSharingEnabled) return null;
    const resolved = await new PortableRootResolver().resolveForProject(input.project);
    return join(resolved.root, 'memory');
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
    await this.engines?.initialize();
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
      pending:
        Number(pending[0].count) +
        (this.engines && input.scope.type === MemoryStoreScopeType.PROJECT
          ? Number((await this.store.db.query('SELECT COUNT(*) AS count FROM memory_engine_outbox WHERE scope=?', [scope]))[0]?.count ?? 0) +
            Number((await this.store.db.query('SELECT COUNT(*) AS count FROM memory_engine_imports WHERE scope=?', [scope]))[0]?.count ?? 0)
          : 0),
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
          await this.reconcileEngine(input);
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
  private async scan(root: string): Promise<Map<string, string>> {
    const output = new Map<string, string>(),
      cases = new Set<string>();
    const visit = async (relative: string) => {
      const directory = relative ? join(root, relative) : root;
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error('Memory projection contains a symbolic link');
        if (entry.name.startsWith('.')) continue;
        const path = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile() && entry.name.endsWith('.md')) {
          try {
            nativeMemoryPath(path);
          } catch {
            continue;
          }
          if (cases.has(path.toLowerCase())) throw new Error('Memory projection contains case collisions');
          cases.add(path.toLowerCase());
          output.set(path, await this.fs.readText(root, path, NATIVE_MEMORY_MAX_DOCUMENT_BYTES));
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
    await runSerializedTransaction(this.store.db, async (manager) => {
      await manager.query(
        'INSERT INTO native_memory_projection VALUES (?,?,?,?,?,?) ON CONFLICT(scope,root,path) DO UPDATE SET base=excluded.base,conflict=excluded.conflict,error=excluded.error',
        [nativeMemoryScope(input), root, path, base, conflict, error],
      );
    });
  }
  private async acknowledge(input: ResolveMemoryStoreInput, path: string, revision: number) {
    await runSerializedTransaction(this.store.db, (manager) =>
      manager.query('DELETE FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', [nativeMemoryScope(input), path, revision]),
    );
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
    const files = rootStat ? await this.scan(root) : new Map<string, string>();
    const previous = await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=?', [nativeMemoryScope(input), root]);
    const checkpoints = new Map<string, ProjectionRow>(previous.map((row: ProjectionRow) => [row.path, row]));
    const records = new Map((await this.store.all(input)).map((row) => [row.path, row]));
    // A missing root is unavailable, never an instruction to delete the entire scope.
    const paths = [...new Set([...files.keys(), ...records.keys()])];
    const isDeletedFile = (path: string) => {
      const text = files.get(path);
      return text ? Number(decodeNativeMemory(path, text).deleted) : 0;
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
  async engineStatus(input: ResolveMemoryStoreInput) {
    await this.store.initialize();
    await this.engines?.initialize();
    const destination = await this.destination(input);
    const enabled = input.scope.type === MemoryStoreScopeType.PROJECT && destination.enabled;
    const root = input.scope.type === MemoryStoreScopeType.PROJECT && destination.root ? join(destination.root, '..') : null;
    const [row] = enabled
      ? await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
          nativeMemoryScope(input),
          destination.root ?? ':unresolved',
          MEMORY_ENGINE_PORTABLE_PATH,
        ])
      : [];
    const pending =
      this.engines && input.scope.type === MemoryStoreScopeType.PROJECT
        ? await this.store.db.query('SELECT 1 FROM memory_engine_outbox WHERE scope=?', [nativeMemoryScope(input)])
        : [];
    const review = this.engines ? await this.engines.readPortableImport(input) : null;
    return {
      root,
      path: MEMORY_ENGINE_PORTABLE_PATH,
      enabled,
      pending: pending.length,
      conflict: row?.conflict ? (JSON.parse(row.conflict).engineConflict ?? null) : null,
      requiresReview: review !== null,
      draftId: review?.draftId ?? null,
      dependencies: review?.dependencies ?? [],
      errors: [...(await this.status(input)).errors],
    };
  }
  private async reconcileEngine(input: ResolveMemoryStoreInput): Promise<void> {
    if (!this.engines || input.scope.type !== MemoryStoreScopeType.PROJECT) return;
    const memoryRoot = await this.root(input);
    if (!memoryRoot) return;
    const root = join(memoryRoot, '..'),
      scope = nativeMemoryScope(input),
      initial = await this.engines.portableSnapshot(input);
    const effective = initial.effective;
    let database = initial.text,
      projectedRevision = effective.binding.revision;
    const file = await this.fs.readText(root, MEMORY_ENGINE_PORTABLE_PATH, 128 * 1024).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const [row] = await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
      scope,
      memoryRoot,
      MEMORY_ENGINE_PORTABLE_PATH,
    ]);
    const base = row?.base ?? null;
    if (file === database) {
      await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, file);
      const previousReview = await this.engines.readPortableImport(input);
      if (previousReview) await this.engines.discardPortableImport(input, previousReview.digest);
      await this.acknowledgeEngine(input, effective.binding.revision);
      return;
    }
    if (
      file !== base &&
      database !== base &&
      !(
        !row &&
        effective.binding.revision === 1 &&
        (effective.definition.ownerType === 'system' || (effective.definition.templateId === 'system:project' && effective.revision.number === 1))
      )
    ) {
      await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, base, JSON.stringify({ database: null, file, engineConflict: { database, file } }));
      return;
    }
    if (file !== base && file !== null) {
      const imported = await this.engines.importPortable(input, file, effective.binding.revision);
      if (imported.requiresReview) return;
      const next = await this.engines.portableSnapshot(input);
      database = next.text;
      projectedRevision = next.effective.binding.revision;
    } else if (file === null && base !== null && database === base) {
      await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, base, JSON.stringify({ database: null, file, engineConflict: { database, file } }));
      return;
    }
    if (database !== null) {
      await this.fs.writeTextAtomic(root, MEMORY_ENGINE_PORTABLE_PATH, database, { expectedText: file });
      if ((await this.fs.readText(root, MEMORY_ENGINE_PORTABLE_PATH)) !== database) throw new Error('Engine projection readback failed');
      await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, database);
      await this.acknowledgeEngine(input, projectedRevision);
    }
  }
  private async acknowledgeEngine(input: ResolveMemoryStoreInput, revision: number) {
    if (!this.engines) return;
    await runSerializedTransaction(this.store.db, (manager) =>
      manager.query('DELETE FROM memory_engine_outbox WHERE scope=? AND revision=?', [nativeMemoryScope(input), revision]),
    );
  }
  resolveEngineConflict(input: ResolveMemoryStoreInput, options: { resolution: 'database' | 'file'; expectedBindingRevision: number }) {
    const scope = nativeMemoryScope(input);
    const prior = this.locks.get(scope) ?? Promise.resolve();
    const result = prior.catch(() => undefined).then(() => this.resolveEngineConflictUnlocked(input, options));
    this.locks.set(scope, result);
    return result;
  }
  private async resolveEngineConflictUnlocked(input: ResolveMemoryStoreInput, options: { resolution: 'database' | 'file'; expectedBindingRevision: number }) {
    if (!this.engines || input.scope.type !== MemoryStoreScopeType.PROJECT) throw new Error('Project engine projection unavailable');
    const memoryRoot = await this.root(input);
    if (!memoryRoot) throw new Error('Engine projection disabled');
    const root = join(memoryRoot, '..');
    const [row] = await this.store.db.query('SELECT * FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [
      nativeMemoryScope(input),
      memoryRoot,
      MEMORY_ENGINE_PORTABLE_PATH,
    ]);
    const conflict = row?.conflict ? JSON.parse(row.conflict).engineConflict : null;
    if (!conflict) throw new Error('Engine configuration conflict not found');
    const effective = await this.engines.read(input);
    if (effective.binding.revision !== options.expectedBindingRevision) throw new Error('Engine binding changed');
    const file = await this.fs.readText(root, MEMORY_ENGINE_PORTABLE_PATH, 128 * 1024).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const database = await this.engines.portable(input);
    if (file !== conflict.file || database !== conflict.database) throw new Error('Engine conflict changed; reconcile again');
    if (options.resolution === 'file' && file !== null) {
      const imported = await this.engines.importPortable(input, file, effective.binding.revision);
      if (imported.requiresReview) {
        await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, database);
        return this.engineStatus(input);
      }
    }
    const previousReview = await this.engines.readPortableImport(input);
    const projected = await this.engines.portableSnapshot(input);
    const text = projected.text;
    await this.fs.writeTextAtomic(root, MEMORY_ENGINE_PORTABLE_PATH, text, { expectedText: file });
    await this.checkpoint(input, memoryRoot, MEMORY_ENGINE_PORTABLE_PATH, text);
    await this.acknowledgeEngine(input, projected.effective.binding.revision);
    if (previousReview) await this.engines.discardPortableImport(input, previousReview.digest);
    return this.engineStatus(input);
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
