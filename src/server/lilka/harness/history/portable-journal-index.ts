import { Database } from 'bun:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PortableJournalCursor, PortableJournalRecord } from './portable-journal.schema';

/** Per-pass, private disk index. The SQLite pager is bounded; payloads are never indexed. */
export class PortableJournalIndex {
  signature: string | null = null;
  cursor: PortableJournalCursor | null = null;
  lastRecord: PortableJournalRecord | null = null;
  readonly cursorPath: string;
  private readonly database: Database;

  private constructor(
    private readonly directory: string,
    readonly journalPath: string,
  ) {
    this.cursorPath = join(directory, 'cursor.json');
    this.database = new Database(join(directory, 'index.sqlite'));
    this.database.exec(
      'PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-1024; PRAGMA temp_store=FILE; CREATE TABLE records (id TEXT PRIMARY KEY, sequence INTEGER NOT NULL, digest TEXT NOT NULL)',
    );
  }

  static async create(journalPath: string): Promise<PortableJournalIndex> {
    return new PortableJournalIndex(await mkdtemp(join(tmpdir(), 'lilka-journal-index-')), journalPath);
  }

  find(id: string): { sequence: number; contentDigest: string } | null {
    return this.database.query('SELECT sequence, digest AS contentDigest FROM records WHERE id = ?').get(id) as {
      sequence: number;
      contentDigest: string;
    } | null;
  }

  put(record: PortableJournalRecord): void {
    this.database.query('INSERT OR REPLACE INTO records (id, sequence, digest) VALUES (?, ?, ?)').run(record.id, record.sequence, record.contentDigest);
    this.lastRecord = record;
  }

  clear(): void {
    this.database.exec('DELETE FROM records');
    this.cursor = null;
    this.lastRecord = null;
  }

  async close(): Promise<void> {
    this.database.close();
    await rm(this.directory, { recursive: true, force: true });
  }
}
