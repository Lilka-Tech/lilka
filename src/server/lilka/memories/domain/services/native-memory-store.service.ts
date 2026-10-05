import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type MemoryRecordMetadata, MemoryRecordMetadataSchema } from '../memory-engine.types';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';

export const NATIVE_MEMORY_MAX_BODY_BYTES = 1024 * 1024;
export const NATIVE_MEMORY_MAX_DOCUMENT_BYTES = NATIVE_MEMORY_MAX_BODY_BYTES + 8192;
export const NATIVE_MEMORY_MAX_TITLE_LENGTH = 300;
export interface NativeMemoryRecord {
  metadata?: MemoryRecordMetadata;
  id: string;
  path: string;
  body: string;
  title: string;
  revision: number;
  digest: string;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
  sourceIds: string[];
  taskId: string | null;
}
export const memoryDigest = (body: string) => createHash('sha256').update(body).digest('hex');
export function nativeMemoryPath(path: string): string {
  if (path.length > 1024) throw new BadRequestException('Memory path is too long');
  if (path !== 'memory.md' && (!path.includes('/') || !path.endsWith('.md')))
    throw new BadRequestException('Other memories must be Markdown documents in subfolders');
  if (
    /^[A-Za-z]:/.test(path) ||
    [...path].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.split('/').some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))
  )
    throw new BadRequestException('Unsafe memory path');
  return path;
}
export function nativeMemoryScope(input: ResolveMemoryStoreInput): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(input.scope.id)) throw new BadRequestException('Invalid memory scope identity');
  if (input.scope.type === MemoryStoreScopeType.PROJECT && input.project?.id !== input.scope.id)
    throw new BadRequestException('Project does not match memory scope');
  return `${input.scope.type}:${input.scope.id}`;
}
const record = (row: { payload: string; revision: number; deleted: number }): NativeMemoryRecord => ({
  ...JSON.parse(row.payload),
  revision: Number(row.revision),
  deleted: Boolean(row.deleted),
});

@Injectable()
export class NativeMemoryStoreService {
  private initialization: Promise<void> | null = null;
  constructor(@InjectDataSource() readonly db: DataSource) {}
  initialize(): Promise<void> {
    if (this.initialization) return this.initialization;
    this.initialization = this.initializeSchema().catch((error) => {
      this.initialization = null;
      throw error;
    });
    return this.initialization;
  }
  private async initializeSchema(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS native_memory_schema (version INTEGER PRIMARY KEY)');
      await manager.query('CREATE TABLE IF NOT EXISTS native_memory_activation (scope TEXT PRIMARY KEY, activated_at TEXT NOT NULL)');
      await manager.query(
        'CREATE TABLE IF NOT EXISTS native_memories (scope TEXT NOT NULL, path TEXT NOT NULL COLLATE NOCASE, id TEXT NOT NULL, revision INTEGER NOT NULL, deleted INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(scope,path))',
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS native_memory_active_identity ON native_memories(scope,id) WHERE deleted=0');
      await manager.query(
        'CREATE TABLE IF NOT EXISTS native_memory_outbox (scope TEXT NOT NULL, path TEXT NOT NULL COLLATE NOCASE, revision INTEGER NOT NULL, PRIMARY KEY(scope,path))',
      );
      await manager.query(
        'CREATE TABLE IF NOT EXISTS native_memory_requests (scope TEXT NOT NULL, request_key TEXT NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(scope,request_key))',
      );
      await manager.query(
        'CREATE TABLE IF NOT EXISTS native_memory_projection (scope TEXT NOT NULL, root TEXT NOT NULL, path TEXT NOT NULL, base TEXT, conflict TEXT, error TEXT, PRIMARY KEY(scope,root,path))',
      );
      await manager.query('CREATE TABLE IF NOT EXISTS native_memory_settings (scope TEXT PRIMARY KEY, enabled INTEGER NOT NULL)');
      await manager.query(
        'CREATE TABLE IF NOT EXISTS native_memory_migration (scope TEXT NOT NULL, source TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(scope,source))',
      );
      await manager.query('INSERT OR IGNORE INTO native_memory_schema(version) VALUES (1)');
    });
  }
  async readInjection(input: ResolveMemoryStoreInput): Promise<boolean> {
    await this.initialize();
    const [row] = await this.db.query('SELECT enabled FROM native_memory_settings WHERE scope=?', [nativeMemoryScope(input)]);
    return row ? Boolean(row.enabled) : true;
  }
  async setInjection(input: ResolveMemoryStoreInput, enabled: boolean): Promise<boolean> {
    await this.initialize();
    await runSerializedTransaction(this.db, (manager) =>
      manager.query('INSERT INTO native_memory_settings VALUES (?,?) ON CONFLICT(scope) DO UPDATE SET enabled=excluded.enabled', [
        nativeMemoryScope(input),
        Number(enabled),
      ]),
    );
    return enabled;
  }
  async all(input: ResolveMemoryStoreInput): Promise<NativeMemoryRecord[]> {
    await this.initialize();
    return (await this.db.query('SELECT * FROM native_memories WHERE scope=? ORDER BY path', [nativeMemoryScope(input)])).map(record);
  }
  async list(input: ResolveMemoryStoreInput, options: { offset?: number; limit?: number } = {}) {
    await this.initialize();
    const scope = nativeMemoryScope(input);
    const offset = Math.max(0, options.offset ?? 0),
      limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const rows = await this.db.query('SELECT * FROM native_memories WHERE scope=? AND deleted=0 ORDER BY path LIMIT ? OFFSET ?', [scope, limit, offset]);
    const [count] = await this.db.query('SELECT COUNT(*) AS count FROM native_memories WHERE scope=? AND deleted=0', [scope]);
    return { records: rows.map(record), total: Number(count.count) };
  }
  async read(input: ResolveMemoryStoreInput, path: string): Promise<NativeMemoryRecord | null> {
    nativeMemoryPath(path);
    await this.initialize();
    const [row] = await this.db.query('SELECT * FROM native_memories WHERE scope=? AND path=? AND deleted=0', [nativeMemoryScope(input), path]);
    return row ? record(row) : null;
  }
  async write(
    input: ResolveMemoryStoreInput,
    options: {
      path: string;
      body: string;
      title?: string;
      expectedRevision?: number;
      requestKey?: string;
      sourceIds?: string[];
      taskId?: string;
      id?: string;
      createdAt?: string;
      metadata?: MemoryRecordMetadata;
      authorize?: (manager: EntityManager) => Promise<void>;
      publish?: (manager: EntityManager, record: NativeMemoryRecord) => Promise<void>;
    },
  ): Promise<NativeMemoryRecord> {
    nativeMemoryPath(options.path);
    if (Buffer.byteLength(options.body) > NATIVE_MEMORY_MAX_BODY_BYTES || options.body.includes('\0'))
      throw new BadRequestException('Invalid or oversized memory body');
    if (options.title !== undefined && (options.title.length > NATIVE_MEMORY_MAX_TITLE_LENGTH || options.title.includes('\0')))
      throw new BadRequestException('Invalid or oversized memory title');
    if (options.id !== undefined && (options.id.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(options.id)))
      throw new BadRequestException('Invalid portable memory identity');
    if (options.createdAt !== undefined && (options.createdAt.length > 64 || Number.isNaN(Date.parse(options.createdAt))))
      throw new BadRequestException('Invalid portable memory date');
    if (options.metadata) MemoryRecordMetadataSchema.parse(options.metadata);
    return this.mutate(input, options, false);
  }
  async remove(
    input: ResolveMemoryStoreInput,
    options: { path: string; expectedRevision?: number; requestKey?: string; id?: string; title?: string; createdAt?: string },
  ): Promise<NativeMemoryRecord> {
    return this.mutate(input, { ...options, body: '' }, true);
  }
  private async mutate(
    input: ResolveMemoryStoreInput,
    options: {
      path: string;
      body: string;
      title?: string;
      expectedRevision?: number;
      requestKey?: string;
      sourceIds?: string[];
      taskId?: string;
      id?: string;
      createdAt?: string;
      metadata?: MemoryRecordMetadata;
      authorize?: (manager: EntityManager) => Promise<void>;
      publish?: (manager: EntityManager, record: NativeMemoryRecord) => Promise<void>;
    },
    deleted: boolean,
  ): Promise<NativeMemoryRecord> {
    const scope = nativeMemoryScope(input);
    nativeMemoryPath(options.path);
    await this.initialize();
    return runSerializedTransaction(this.db, async (manager) => {
      await options.authorize?.(manager);
      if (options.metadata?.skillIds?.length) {
        if (input.scope.type !== MemoryStoreScopeType.PROJECT) throw new BadRequestException('Only project memory can reference project skills');
        for (const skillId of options.metadata.skillIds) {
          const [skill] = await manager.query('SELECT id FROM skill_entity WHERE id=? AND originProjectId=?', [skillId, input.scope.id]);
          if (!skill) throw new BadRequestException('Skill does not belong to this memory project');
        }
      }
      const fingerprint = memoryDigest(JSON.stringify({ ...options, deleted }));
      if (options.requestKey) {
        const [prior] = await manager.query('SELECT * FROM native_memory_requests WHERE scope=? AND request_key=?', [scope, options.requestKey]);
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw new ConflictException('Request key reused with different data');
          const cached: NativeMemoryRecord = JSON.parse(prior.payload);
          await options.publish?.(manager, cached);
          return cached;
        }
      }
      const [row] = await manager.query('SELECT * FROM native_memories WHERE scope=? AND path=?', [scope, options.path]);
      const previous = row ? record(row) : null;
      if (previous && options.path !== previous.path) throw new ConflictException('Memory path differs by letter case');
      if (
        options.expectedRevision !== undefined &&
        options.expectedRevision !== (previous?.revision ?? 0) &&
        !(previous?.deleted && options.expectedRevision === 0)
      )
        throw new ConflictException('Memory revision changed');
      const now = new Date().toISOString();
      const next: NativeMemoryRecord = {
        metadata: deleted
          ? undefined
          : (options.metadata ??
            (previous?.metadata && previous.body !== options.body
              ? { ...previous.metadata, validity: 'review' as const, claims: [], verifiedAt: undefined }
              : previous?.metadata)),
        id: previous?.deleted && !deleted ? (options.id ?? randomUUID()) : (previous?.id ?? options.id ?? randomUUID()),
        path: options.path,
        body: options.body,
        title: deleted ? '' : (options.title ?? previous?.title ?? (options.path.split('/').at(-1) ?? options.path).slice(0, NATIVE_MEMORY_MAX_TITLE_LENGTH)),
        revision: (previous?.revision ?? 0) + 1,
        digest: memoryDigest(options.body),
        deleted,
        createdAt: previous?.createdAt ?? options.createdAt ?? now,
        updatedAt: now,
        sourceIds: deleted ? [] : (options.sourceIds ?? previous?.sourceIds ?? []),
        taskId: deleted ? null : (options.taskId ?? previous?.taskId ?? null),
      };
      await this.save(manager, scope, next);
      if (deleted) await this.redactRequests(manager, scope, options.path);
      if (options.requestKey)
        await manager.query('INSERT INTO native_memory_requests VALUES (?,?,?,?)', [scope, options.requestKey, fingerprint, JSON.stringify(next)]);
      await options.publish?.(manager, next);
      return next;
    });
  }
  private async save(manager: EntityManager, scope: string, next: NativeMemoryRecord) {
    await manager.query(
      'INSERT INTO native_memories VALUES (?,?,?,?,?,?) ON CONFLICT(scope,path) DO UPDATE SET id=excluded.id,revision=excluded.revision,deleted=excluded.deleted,payload=excluded.payload',
      [scope, next.path, next.id, next.revision, Number(next.deleted), JSON.stringify(next)],
    );
    await manager.query('INSERT INTO native_memory_outbox VALUES (?,?,?) ON CONFLICT(scope,path) DO UPDATE SET revision=excluded.revision', [
      scope,
      next.path,
      next.revision,
    ]);
  }
  async move(input: ResolveMemoryStoreInput, options: { path: string; toPath: string; expectedRevision?: number }): Promise<NativeMemoryRecord> {
    nativeMemoryPath(options.path);
    nativeMemoryPath(options.toPath);
    if (options.path === 'memory.md' || options.toPath === 'memory.md') throw new BadRequestException('Principal memory cannot be moved');
    await this.initialize();
    const scope = nativeMemoryScope(input);
    return runSerializedTransaction(this.db, async (manager) => {
      const [row] = await manager.query('SELECT * FROM native_memories WHERE scope=? AND path=?', [scope, options.path]);
      if (!row || row.deleted) throw new BadRequestException('Memory not found');
      const old = record(row);
      if (options.expectedRevision !== undefined && old.revision !== options.expectedRevision) throw new ConflictException('Memory revision changed');
      const [destination] = await manager.query('SELECT * FROM native_memories WHERE scope=? AND path=?', [scope, options.toPath]);
      if (destination && !destination.deleted) throw new ConflictException('Destination already exists');
      await manager.query('DELETE FROM native_memories WHERE scope=? AND path=?', [scope, options.path]);
      await this.save(manager, scope, {
        ...old,
        id: old.id,
        revision: old.revision + 1,
        deleted: true,
        metadata: undefined,
        body: '',
        title: '',
        sourceIds: [],
        taskId: null,
        digest: memoryDigest(''),
      });
      await this.redactRequests(manager, scope, options.path);
      const next = { ...old, path: options.toPath, revision: Math.max(old.revision, destination?.revision ?? 0) + 1, updatedAt: new Date().toISOString() };
      await this.save(manager, scope, next);
      return next;
    });
  }
  private async redactRequests(manager: EntityManager, scope: string, path: string, expectedBody?: string) {
    const rows: Array<{ requestKey: string; payload: string }> = await manager.query(
      "SELECT request_key AS requestKey,payload FROM native_memory_requests WHERE scope=? AND json_extract(payload,'$.path')=?",
      [scope, path],
    );
    for (const row of rows) {
      const cached: NativeMemoryRecord = JSON.parse(row.payload);
      if (expectedBody !== undefined && cached.body !== expectedBody) continue;
      const redacted = { ...cached, body: '', metadata: undefined, title: '', digest: memoryDigest(''), deleted: true, sourceIds: [], taskId: null };
      await manager.query('UPDATE native_memory_requests SET payload=? WHERE scope=? AND request_key=?', [JSON.stringify(redacted), scope, row.requestKey]);
    }
  }
  async purgeRecord(input: ResolveMemoryStoreInput, options: { path: string; expectedBody?: string; expectedRevision?: number }): Promise<void> {
    nativeMemoryPath(options.path);
    await this.initialize();
    const scope = nativeMemoryScope(input);
    await runSerializedTransaction(this.db, async (manager) => {
      const [row] = await manager.query('SELECT * FROM native_memories WHERE scope=? AND path=?', [scope, options.path]);
      if (!row) return;
      const previous = record(row);
      if (options.expectedBody !== undefined && previous.body !== options.expectedBody) throw new ConflictException('Memory body changed');
      if (options.expectedRevision !== undefined && previous.revision !== options.expectedRevision) throw new ConflictException('Memory revision changed');
      await this.save(manager, scope, {
        ...previous,
        metadata: undefined,
        body: '',
        title: '',
        digest: memoryDigest(''),
        deleted: true,
        sourceIds: [],
        taskId: null,
        revision: previous.revision + 1,
        updatedAt: new Date().toISOString(),
      });
      await this.redactRequests(manager, scope, options.path);
      await manager.query('DELETE FROM native_memory_projection WHERE scope=? AND path=?', [scope, options.path]);
    });
  }
  async purgeCaches(input: ResolveMemoryStoreInput, options: { path: string; expectedBody: string }): Promise<void> {
    nativeMemoryPath(options.path);
    await this.initialize();
    const scope = nativeMemoryScope(input);
    await runSerializedTransaction(this.db, async (manager) => {
      await this.redactRequests(manager, scope, options.path, options.expectedBody);
      const rows: Array<{ root: string; base: string | null; conflict: string | null }> = await manager.query(
        'SELECT * FROM native_memory_projection WHERE scope=? AND path=?',
        [scope, options.path],
      );
      for (const row of rows) {
        const conflict = row.conflict ? JSON.parse(row.conflict) : null;
        const oldBase = row.base?.endsWith(` -->\n${options.expectedBody}`) ?? false;
        const oldConflict = conflict?.database?.body === options.expectedBody || conflict?.file?.endsWith(` -->\n${options.expectedBody}`);
        if (oldBase || oldConflict)
          await manager.query('UPDATE native_memory_projection SET base=?,conflict=? WHERE scope=? AND root=? AND path=?', [
            oldBase ? null : row.base,
            oldConflict ? null : row.conflict,
            scope,
            row.root,
            options.path,
          ]);
      }
    });
  }
  async scopeDigest(input: ResolveMemoryStoreInput): Promise<string> {
    return memoryDigest(JSON.stringify((await this.all(input)).map((row) => ({ id: row.id, path: row.path, digest: row.digest, deleted: row.deleted }))));
  }
  async search(input: ResolveMemoryStoreInput, options: { query: string; offset?: number; limit?: number }) {
    await this.initialize();
    const scope = nativeMemoryScope(input);
    const query = options.query.toLowerCase();
    const offset = Math.max(0, options.offset ?? 0),
      limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const condition = "scope=? AND deleted=0 AND instr(lower(json_extract(payload,'$.title') || char(10) || json_extract(payload,'$.body')),?)>0";
    const rows = await this.db.query(`SELECT * FROM native_memories WHERE ${condition} ORDER BY path LIMIT ? OFFSET ?`, [scope, query, limit, offset]);
    const [count] = await this.db.query(`SELECT COUNT(*) AS count FROM native_memories WHERE ${condition}`, [scope, query]);
    return { records: rows.map(record), total: Number(count.count) };
  }
}
