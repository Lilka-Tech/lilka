import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { Injectable } from '@nestjs/common';
import { withPortableRootLock } from '../portable/portable-root-lock';
import { PortableHistorySanitizer } from './portable-history-sanitizer.service';
import {
  PORTABLE_JOURNAL_MAX_RECORD_BYTES,
  type PortableJournalCursor,
  PortableJournalCursorSchema,
  type PortableJournalReadResult,
  type PortableJournalRecord,
  PortableJournalRecordSchema,
} from './portable-journal.schema';
import { PortableJournalIndex } from './portable-journal-index';

const EMPTY_DIGEST = `sha256:${createHash('sha256').digest('hex')}`;

export interface PortableJournalAppendOptions {
  assignSequence?: boolean;
  index?: PortableJournalIndex;
}

export interface PortableJournalReadOptions {
  signal?: AbortSignal;
  onProgress?: (progress: { byteOffset: number; fileSize: number; recordsRead: number; mode: 'tail' | 'rebuild' }) => void;
}

@Injectable()
export class PortableJournalService {
  constructor(private readonly sanitizer: PortableHistorySanitizer) {}

  createRecord(input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest'>): PortableJournalRecord {
    const sanitizedPayload = this.sanitizer.sanitize(input.payload) as Record<string, unknown>;
    const base = JSON.parse(
      JSON.stringify({
        ...input,
        payload: sanitizedPayload,
        schemaVersion: 1 as const,
      }),
    ) as Omit<PortableJournalRecord, 'contentDigest'>;
    const contentDigest = this.digest(Buffer.from(this.canonical(base)));
    return PortableJournalRecordSchema.parse({ ...base, contentDigest });
  }

  async append(
    portableRoot: string,
    relativePath: string,
    input: PortableJournalRecord,
    options: PortableJournalAppendOptions = {},
  ): Promise<PortableJournalCursor> {
    const path = this.safePath(portableRoot, relativePath, '.ndjson');
    let record = this.validateRecord(input);
    await this.assertNoSymlinkComponents(portableRoot, path);
    await mkdir(dirname(path), { recursive: true });
    await this.assertNoSymlinkComponents(portableRoot, path);
    return this.withLock(path, async () => {
      await this.recoverAppend(path);
      const index = options.index;
      if (index) await this.refreshIndex(path, index);
      const previous = index ? index.lastRecord : await this.lastRecord(path);
      if (options.assignSequence) {
        const existing = index ? index.find(record.id) : previous ? await this.findRecord(path, record.id) : null;
        if (existing) {
          const comparable = this.resequence(record, existing.sequence);
          if (existing.contentDigest !== comparable.contentDigest) throw new Error(`Duplicate journal identity with different content: ${record.id}`);
          return index?.cursor ?? this.cursorFor(path, previous?.sequence ?? existing.sequence);
        }
        record = this.resequence(record, (previous?.sequence ?? 0) + 1);
      }
      const encoded = `${JSON.stringify(record)}\n`;
      if (Buffer.byteLength(encoded) > PORTABLE_JOURNAL_MAX_RECORD_BYTES)
        throw new Error(`Portable journal record exceeds ${PORTABLE_JOURNAL_MAX_RECORD_BYTES} bytes`);
      if (previous) {
        if (previous.aggregateId !== record.aggregateId || previous.aggregateGeneration !== record.aggregateGeneration)
          throw new Error('Journal aggregate identity/generation mismatch');
        if (record.sequence <= previous.sequence) {
          const existing = await this.findRecord(path, record.id);
          if (existing?.contentDigest === record.contentDigest && existing.sequence === record.sequence) return this.cursorFor(path, previous.sequence);
          throw new Error(`Duplicate journal identity or sequence with different content: ${record.id}`);
        }
        if (record.sequence !== previous.sequence + 1) throw new Error(`Journal sequence must be ${previous.sequence + 1}`);
        if (record.supersedes && record.supersedes !== previous.id && !(await this.containsId(path, record.supersedes)))
          throw new Error(`Superseded record does not exist: ${record.supersedes}`);
      } else if (record.sequence !== 1) throw new Error('The first journal sequence must be 1');
      // The marker is durable before append; removal commits the new tail.
      // Readers take the same kernel lock and roll back only an uncommitted
      // append after a killed writer. Previously committed bytes never change.
      const handle = await this.openNoFollow(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT, 0o600);
      try {
        const details = await handle.stat();
        await this.writeAppendMarker(path, { byteOffset: details.size, fileIdentity: `${details.dev}:${details.ino}` });
        await handle.writeFile(encoded);
        await handle.sync();
        await unlink(`${path}.pending`);
        await this.syncDirectory(dirname(path));
      } finally {
        await handle.close();
      }
      const cursor = await this.cursorFor(path, record.sequence);
      if (index) {
        index.put(record);
        index.cursor = cursor;
        index.signature = await this.fileSignature(path);
      }
      return cursor;
    });
  }

  async withIndex<T>(root: string, relativePath: string, operation: (options: PortableJournalAppendOptions) => Promise<T>): Promise<T> {
    const index = await PortableJournalIndex.create(this.safePath(root, relativePath, '.ndjson'));
    try {
      return await operation({ assignSequence: true, index });
    } finally {
      await index.close();
    }
  }

  private async fileSignature(path: string): Promise<string> {
    const details = await stat(path, { bigint: true });
    return `${details.dev}:${details.ino}:${details.size}:${details.mtimeNs}:${details.ctimeNs}`;
  }

  private async refreshIndex(path: string, index: PortableJournalIndex): Promise<void> {
    if (index.journalPath !== path) throw new Error('Portable journal index belongs to another journal');
    const signature = await this.fileSignature(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (signature === index.signature) return;
    index.clear();
    await unlink(index.cursorPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (signature) {
      const result = await this.readIncrementalUnlocked(dirname(path), basename(path), index.cursorPath, (record) => index.put(record));
      index.cursor = result.cursor;
    }
    index.signature = signature;
  }

  async readIncremental(
    portableRoot: string,
    relativePath: string,
    cursorPath: string,
    consume: (record: PortableJournalRecord) => Promise<void> | void,
    options: PortableJournalReadOptions = {},
  ): Promise<PortableJournalReadResult> {
    const path = this.safePath(portableRoot, relativePath, '.ndjson');
    await this.assertNoSymlinkComponents(portableRoot, path);
    return this.withLock(path, async () => {
      await this.recoverAppend(path);
      return this.readIncrementalUnlocked(portableRoot, relativePath, cursorPath, consume, options);
    });
  }

  private async readIncrementalUnlocked(
    portableRoot: string,
    relativePath: string,
    cursorPath: string,
    consume: (record: PortableJournalRecord) => Promise<void> | void,
    options: PortableJournalReadOptions = {},
  ): Promise<PortableJournalReadResult> {
    const path = this.safePath(portableRoot, relativePath, '.ndjson');
    const cursor = await this.readCursor(cursorPath);
    const handle = await this.openNoFollow(path, constants.O_RDONLY);
    const details = await handle.stat();
    const fileIdentity = `${details.dev}:${details.ino}`;
    let mode: 'tail' | 'rebuild' = 'tail';
    let start = cursor?.byteOffset ?? 0;
    let lastSequence = cursor?.lastSequence ?? 0;
    if (!cursor || cursor.byteOffset > details.size || (await this.digestHandle(handle, start)) !== cursor.prefixDigest) {
      mode = 'rebuild';
      start = 0;
      lastSequence = 0;
    }
    let offset = start;
    let recordsRead = 0;
    let remainder = '';
    const decoder = new StringDecoder('utf8');
    let finalDigest = EMPTY_DIGEST;
    try {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      while (offset < details.size) {
        options.signal?.throwIfAborted();
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, details.size - offset), offset);
        if (!bytesRead) break;
        offset += bytesRead;
        const parts = `${remainder}${decoder.write(buffer.subarray(0, bytesRead))}`.split('\n');
        remainder = parts.pop() ?? '';
        for (const line of parts) {
          if (!line) continue;
          if (Buffer.byteLength(line) > PORTABLE_JOURNAL_MAX_RECORD_BYTES) throw new Error('Portable journal record exceeds the size limit');
          const record = this.validateRecord(JSON.parse(line));
          if (record.sequence !== lastSequence + 1) throw new Error(`Invalid journal sequence ${record.sequence}; expected ${lastSequence + 1}`);
          await consume(record);
          lastSequence = record.sequence;
          recordsRead += 1;
        }
        options.onProgress?.({
          byteOffset: offset,
          fileSize: details.size,
          recordsRead,
          mode,
        });
      }
      remainder += decoder.end();
      if (remainder.length) throw new Error('Portable journal ends with a partial record');
      finalDigest = await this.digestHandle(handle, details.size);
    } finally {
      await handle.close();
    }
    const next = PortableJournalCursorSchema.parse({
      schemaVersion: 1,
      byteOffset: details.size,
      lastSequence,
      prefixDigest: finalDigest,
      fileIdentity,
      updatedAt: new Date().toISOString(),
    });
    await this.writeCursor(cursorPath, next);
    return { mode, recordsRead, cursor: next };
  }

  async inspectAppendOnly(basePath: string, candidatePath: string): Promise<'identical' | 'append' | 'mutation'> {
    const base = await stat(basePath);
    const candidate = await stat(candidatePath);
    if (candidate.size < base.size) return 'mutation';
    const [baseDigest, candidatePrefix] = await Promise.all([this.digestPrefix(basePath, base.size), this.digestPrefix(candidatePath, base.size)]);
    if (baseDigest !== candidatePrefix) return 'mutation';
    return candidate.size === base.size ? 'identical' : 'append';
  }

  private resequence(record: PortableJournalRecord, sequence: number): PortableJournalRecord {
    const { contentDigest: _digest, schemaVersion: _schema, ...input } = record;
    return this.createRecord({ ...input, sequence });
  }

  private validateRecord(input: unknown): PortableJournalRecord {
    const record = PortableJournalRecordSchema.parse(input);
    this.sanitizer.assertSafe(record.payload);
    const { contentDigest: _digest, ...unsigned } = record;
    if (record.contentDigest !== this.digest(Buffer.from(this.canonical(unsigned)))) throw new Error(`Invalid record digest: ${record.id}`);
    return record;
  }

  private async lastRecord(path: string): Promise<PortableJournalRecord | null> {
    try {
      const handle = await this.openNoFollow(path, constants.O_RDONLY);
      const details = await handle.stat();
      if (!details.size) {
        await handle.close();
        return null;
      }
      const length = Math.min(details.size, PORTABLE_JOURNAL_MAX_RECORD_BYTES + 1);
      const buffer = Buffer.allocUnsafe(length);
      try {
        await handle.read(buffer, 0, length, details.size - length);
      } finally {
        await handle.close();
      }
      if (buffer[length - 1] !== 10) throw new Error('Portable journal ends with a partial record');
      const lines = buffer.toString('utf8').trimEnd().split('\n');
      return this.validateRecord(JSON.parse(lines.at(-1) ?? ''));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async containsId(path: string, id: string): Promise<boolean> {
    return Boolean(await this.findRecord(path, id));
  }

  private async findRecord(path: string, id: string): Promise<PortableJournalRecord | null> {
    let found = false;
    let match: PortableJournalRecord | null = null;
    const temporaryCursor = resolve(tmpdir(), `lilka-portable-journal-${randomUUID()}.cursor`);
    try {
      await this.readIncrementalUnlocked(dirname(path), basename(path), temporaryCursor, (record) => {
        if (record.id === id) {
          found = true;
          match = record;
        }
      });
      return found ? match : null;
    } finally {
      await unlink(temporaryCursor).catch(() => undefined);
    }
  }

  private async cursorFor(path: string, lastSequence: number): Promise<PortableJournalCursor> {
    const details = await stat(path);
    return PortableJournalCursorSchema.parse({
      schemaVersion: 1,
      byteOffset: details.size,
      lastSequence,
      prefixDigest: await this.digestPrefix(path, details.size),
      fileIdentity: `${details.dev}:${details.ino}`,
      updatedAt: new Date().toISOString(),
    });
  }

  private async digestPrefix(path: string, bytes: number): Promise<string> {
    if (!bytes) return EMPTY_DIGEST;
    const handle = await this.openNoFollow(path, constants.O_RDONLY);
    return this.digestHandle(handle, bytes, true);
  }

  private async digestHandle(handle: Awaited<ReturnType<typeof open>>, bytes: number, close = false): Promise<string> {
    if (!bytes) {
      if (close) await handle.close();
      return EMPTY_DIGEST;
    }
    const hash = createHash('sha256');
    let offset = 0;
    try {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      while (offset < bytes) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, bytes - offset), offset);
        if (!bytesRead) break;
        hash.update(buffer.subarray(0, bytesRead));
        offset += bytesRead;
      }
    } finally {
      if (close) await handle.close();
    }
    return `sha256:${hash.digest('hex')}`;
  }

  private async openNoFollow(path: string, flags: number, mode?: number) {
    const handle = await open(path, flags | (constants.O_NOFOLLOW ?? 0), mode);
    const details = await handle.stat();
    if (!details.isFile()) {
      await handle.close();
      throw new Error(`Portable journal is not a regular file: ${path}`);
    }
    return handle;
  }

  async assertNoSymlinkComponents(root: string, candidate: string): Promise<void> {
    if ((await lstat(root)).isSymbolicLink()) throw new Error(`Portable journal path cannot contain a symlink: ${root}`);
    const canonicalRoot = await realpath(root);
    const absolute = resolve(candidate);
    const rel = relative(resolve(root), absolute);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Portable journal path escapes root: ${candidate}`);
    let current = resolve(root);
    let deepestExisting = current;
    for (const component of rel.split(sep)) {
      current = resolve(current, component);
      const details = await lstat(current).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!details) break;
      if (details.isSymbolicLink()) throw new Error(`Portable journal path cannot contain a symlink: ${current}`);
      deepestExisting = current;
    }
    const canonicalExisting = await realpath(deepestExisting);
    const parentRelative = relative(canonicalRoot, canonicalExisting);
    if (parentRelative.startsWith('..') || isAbsolute(parentRelative)) throw new Error(`Portable journal path escapes root: ${candidate}`);
  }

  private async readCursor(path: string): Promise<PortableJournalCursor | null> {
    try {
      return PortableJournalCursorSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async writeCursor(path: string, cursor: PortableJournalCursor): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(cursor)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporary, path);
  }

  private async syncDirectory(path: string): Promise<void> {
    const handle = await open(path, constants.O_RDONLY);
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  private async writeAppendMarker(path: string, marker: { byteOffset: number; fileIdentity: string }): Promise<void> {
    const temporary = `${path}.${randomUUID()}.pending.tmp`;
    try {
      const handle = await this.openNoFollow(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      try {
        await handle.writeFile(JSON.stringify(marker));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, `${path}.pending`);
      await this.syncDirectory(dirname(path));
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
  }

  private async recoverAppend(path: string): Promise<void> {
    let marker: { byteOffset: number; fileIdentity: string };
    try {
      const pending = await this.openNoFollow(`${path}.pending`, constants.O_RDONLY);
      try {
        marker = JSON.parse(await pending.readFile('utf8'));
      } finally {
        await pending.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const handle = await this.openNoFollow(path, constants.O_RDWR);
    try {
      const details = await handle.stat();
      if (
        !Number.isSafeInteger(marker.byteOffset) ||
        marker.byteOffset < 0 ||
        marker.byteOffset > details.size ||
        marker.fileIdentity !== `${details.dev}:${details.ino}`
      )
        throw new Error(`Invalid interrupted journal append marker: ${path}`);
      await handle.truncate(marker.byteOffset);
      await handle.sync();
      await unlink(`${path}.pending`);
      await this.syncDirectory(dirname(path));
      console.warn(
        JSON.stringify({
          event: 'portable-journal-append-recovered',
          path,
          committedBytes: marker.byteOffset,
          discardedUncommittedBytes: details.size - marker.byteOffset,
        }),
      );
    } finally {
      await handle.close();
    }
  }

  private async withLock<T>(path: string, operation: () => Promise<T>): Promise<T> {
    return withPortableRootLock(dirname(path), operation, `.${basename(path)}.lock`);
  }

  private safePath(root: string, relativePath: string, suffix: string): string {
    if (!relativePath.endsWith(suffix) || relativePath.includes('..') || relativePath.startsWith('/') || relativePath.includes('\\'))
      throw new Error(`Unsafe portable journal path: ${relativePath}`);
    const canonicalRoot = resolve(root);
    const candidate = resolve(canonicalRoot, relativePath);
    if (candidate !== canonicalRoot && !candidate.startsWith(`${canonicalRoot}${sep}`)) throw new Error(`Portable journal path escapes root: ${relativePath}`);
    return candidate;
  }

  private canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((entry) => this.canonical(entry)).join(',')}]`;
    if (value && typeof value === 'object')
      return `{${Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => `${JSON.stringify(key)}:${this.canonical(entry)}`)
        .join(',')}}`;
    return JSON.stringify(value);
  }

  private digest(value: Buffer): string {
    return `sha256:${createHash('sha256').update(value).digest('hex')}`;
  }
}
