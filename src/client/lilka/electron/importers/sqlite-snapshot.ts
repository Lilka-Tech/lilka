import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === 'EPERM' || code === 'EACCES';
}

export function withSqliteSnapshot<T>(sourceDbPath: string, reader: (db: DatabaseSync) => T): T {
  const tempDir = mkdtempSync(join(tmpdir(), 'lilka-browser-sqlite-'));
  const targetPath = join(tempDir, basename(sourceDbPath));
  try {
    copyFileSync(sourceDbPath, targetPath);
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${sourceDbPath}${suffix}`;
      if (existsSync(sidecar)) {
        try {
          copyFileSync(sidecar, `${targetPath}${suffix}`);
        } catch {
          /* best-effort sidecar copy */
        }
      }
    }
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      return reader(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
