import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { PortableJournalRecord } from './portable-journal.schema';
import { PortableJournalRecordSchema } from './portable-journal.schema';
import { PortableJournalService } from './portable-journal.service';

interface OutboxEntry {
  schemaVersion: 1;
  portableRoot: string;
  relativePath: string;
  record: PortableJournalRecord;
}

/**
 * Local durable bridge for database + filesystem convergence. Callers enqueue
 * inside/after their database transaction and acknowledge only after append.
 * Replaying pending entries is idempotent, so either crash ordering converges.
 */
@Injectable()
export class PortableJournalOutbox {
  constructor(private readonly journals: PortableJournalService) {}

  async enqueue(localStateRoot: string, input: OutboxEntry): Promise<string> {
    const root = this.safeRoot(localStateRoot);
    await mkdir(root, { recursive: true });
    const id = `${String(input.record.sequence).padStart(16, '0')}-${input.record.id}.json`;
    const target = join(root, id);
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
    const entry: OutboxEntry = {
      ...input,
      schemaVersion: 1,
      record: PortableJournalRecordSchema.parse(input.record),
    };
    await writeFile(temporary, `${JSON.stringify(entry)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporary, target);
    return target;
  }

  async flush(localStateRoot: string): Promise<{ appended: number; failed: number }> {
    const root = this.safeRoot(localStateRoot);
    const files = await readdir(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    let appended = 0;
    let failed = 0;
    for (const file of files.filter((name) => name.endsWith('.json')).sort()) {
      const path = join(root, file);
      try {
        const entry = JSON.parse(await readFile(path, 'utf8')) as OutboxEntry;
        await this.journals.append(entry.portableRoot, entry.relativePath, PortableJournalRecordSchema.parse(entry.record));
        await unlink(path);
        appended += 1;
      } catch {
        failed += 1;
        break;
      }
    }
    return { appended, failed };
  }

  private safeRoot(input: string): string {
    const root = resolve(input);
    if (root === sep) throw new Error('Outbox cannot use the filesystem root');
    return root;
  }
}
