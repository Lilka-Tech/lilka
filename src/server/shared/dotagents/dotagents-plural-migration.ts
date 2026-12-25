import { type Dirent, lstatSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync } from 'node:fs';
import { lstat, readdir, readFile, rename, rmdir, unlink } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

export const DOTAGENTS_PLURAL_MIGRATIONS: readonly (readonly [legacyDir: string, targetDir: string])[] = [
  ['memory', 'memories'],
  ['knowledge', 'knowledges'],
] as const;

const activeMigrations = new Map<string, Promise<unknown>>();

function isBlankBuffer(buffer: Buffer): boolean {
  if (buffer.length === 0) return true;
  if (buffer.includes(0)) return false;
  return buffer.toString('utf8').trim().length === 0;
}

function backupCandidateName(name: string, attempt: number): string {
  const ext = extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  return attempt === 1 ? `${stem}.migrated-backup${ext}` : `${stem}.migrated-backup-${attempt}${ext}`;
}

async function resolveBackupDestination(toDir: string, name: string, sourceBytes: Buffer | null): Promise<{ path: string; identical: boolean }> {
  for (let attempt = 1; attempt <= 10_000; attempt += 1) {
    const candidate = join(toDir, backupCandidateName(name, attempt));
    const stat = await lstat(candidate).catch(() => null);
    if (!stat) return { path: candidate, identical: false };
    if (sourceBytes && stat.isFile() && !stat.isSymbolicLink()) {
      const existing = await readFile(candidate).catch(() => null);
      if (existing?.equals(sourceBytes)) return { path: candidate, identical: true };
    }
  }
  throw new Error(`Unable to allocate unique migration backup path for ${name} in ${toDir}`);
}

function resolveBackupDestinationSync(toDir: string, name: string, sourceBytes: Buffer | null): { path: string; identical: boolean } {
  for (let attempt = 1; attempt <= 10_000; attempt += 1) {
    const candidate = join(toDir, backupCandidateName(name, attempt));
    let stat: ReturnType<typeof lstatSync> | null = null;
    try {
      stat = lstatSync(candidate);
    } catch {
      stat = null;
    }
    if (!stat) return { path: candidate, identical: false };
    if (sourceBytes && stat.isFile() && !stat.isSymbolicLink()) {
      try {
        const existing = readFileSync(candidate);
        if (existing.equals(sourceBytes)) return { path: candidate, identical: true };
      } catch {
        // Keep searching for an unused name.
      }
    }
  }
  throw new Error(`Unable to allocate unique migration backup path for ${name} in ${toDir}`);
}

async function mergeDirectory(fromDir: string, toDir: string): Promise<void> {
  const entries = await readdir(fromDir, { withFileTypes: true }).catch(() => null);
  if (!entries) return;

  for (const entry of entries) {
    const fromPath = join(fromDir, entry.name);
    const toPath = join(toDir, entry.name);
    const fromStat = await lstat(fromPath).catch(() => null);
    if (!fromStat || fromStat.isSymbolicLink()) continue;

    const toStat = await lstat(toPath).catch(() => null);
    if (!toStat) {
      await rename(fromPath, toPath);
      continue;
    }

    if (fromStat.isDirectory() && toStat.isDirectory() && !toStat.isSymbolicLink()) {
      await mergeDirectory(fromPath, toPath);
      await rmdir(fromPath).catch(() => undefined);
      continue;
    }

    if (fromStat.isFile() && toStat.isFile() && !toStat.isSymbolicLink()) {
      const [fromBuf, toBuf] = await Promise.all([readFile(fromPath), readFile(toPath)]);
      if (fromBuf.equals(toBuf)) {
        await unlink(fromPath);
      } else if (isBlankBuffer(toBuf) && !isBlankBuffer(fromBuf)) {
        await rename(fromPath, toPath);
      } else if (isBlankBuffer(fromBuf)) {
        await unlink(fromPath);
      } else {
        const backup = await resolveBackupDestination(toDir, entry.name, fromBuf);
        if (backup.identical) await unlink(fromPath);
        else await rename(fromPath, backup.path);
      }
      continue;
    }

    // Type mismatch (e.g. file vs directory): preserve legacy entry under a unique backup name.
    const backup = await resolveBackupDestination(toDir, entry.name, null);
    await rename(fromPath, backup.path);
  }
}

function readDirEntriesSync(dir: string): Dirent[] | null {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
}

function mergeDirectorySync(fromDir: string, toDir: string): void {
  const entries = readDirEntriesSync(fromDir);
  if (!entries) return;

  for (const entry of entries) {
    const fromPath = join(fromDir, entry.name);
    const toPath = join(toDir, entry.name);
    let fromStat: ReturnType<typeof lstatSync>;
    try {
      fromStat = lstatSync(fromPath);
    } catch {
      continue;
    }
    if (fromStat.isSymbolicLink()) continue;

    let toStat: ReturnType<typeof lstatSync> | null = null;
    try {
      toStat = lstatSync(toPath);
    } catch {
      toStat = null;
    }

    if (!toStat) {
      renameSync(fromPath, toPath);
      continue;
    }

    if (fromStat.isDirectory() && toStat.isDirectory() && !toStat.isSymbolicLink()) {
      mergeDirectorySync(fromPath, toPath);
      try {
        rmdirSync(fromPath);
      } catch {
        // Leave non-empty directories intact; never use rm -rf.
      }
      continue;
    }

    if (fromStat.isFile() && toStat.isFile() && !toStat.isSymbolicLink()) {
      const fromBuf = readFileSync(fromPath);
      const toBuf = readFileSync(toPath);
      if (fromBuf.equals(toBuf)) {
        unlinkSync(fromPath);
      } else if (isBlankBuffer(toBuf) && !isBlankBuffer(fromBuf)) {
        renameSync(fromPath, toPath);
      } else if (isBlankBuffer(fromBuf)) {
        unlinkSync(fromPath);
      } else {
        const backup = resolveBackupDestinationSync(toDir, entry.name, fromBuf);
        if (backup.identical) unlinkSync(fromPath);
        else renameSync(fromPath, backup.path);
      }
      continue;
    }

    const backup = resolveBackupDestinationSync(toDir, entry.name, null);
    renameSync(fromPath, backup.path);
  }
}

async function hasDotAgentsMemoryLayout(memoryDir: string): Promise<boolean> {
  const briefStat = await lstat(join(memoryDir, 'BRIEF.md')).catch(() => null);
  if (briefStat?.isFile()) return true;
  const workHistoryStat = await lstat(join(memoryDir, 'work', 'history.md')).catch(() => null);
  if (workHistoryStat?.isFile()) return true;
  const factEntries = await readdir(join(memoryDir, 'facts'), { withFileTypes: true }).catch(() => null);
  if (factEntries?.some((entry) => entry.isFile() && entry.name.endsWith('.txt'))) return true;
  return false;
}

function hasDotAgentsMemoryLayoutSync(memoryDir: string): boolean {
  try {
    if (lstatSync(join(memoryDir, 'BRIEF.md')).isFile()) return true;
  } catch {}
  try {
    if (lstatSync(join(memoryDir, 'work', 'history.md')).isFile()) return true;
  } catch {}
  const entries = readDirEntriesSync(join(memoryDir, 'facts'));
  if (entries?.some((entry) => entry.isFile() && entry.name.endsWith('.txt'))) return true;
  return false;
}

function isPlainDirectory(stat: { isSymbolicLink(): boolean; isDirectory(): boolean } | null | undefined): boolean {
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

function safeLstatSync(targetPath: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(targetPath);
  } catch {
    return null;
  }
}

async function migrateSinglePluralDir(root: string, legacyName: string, targetName: string): Promise<string | null> {
  const legacyPath = join(root, legacyName);
  const targetPath = join(root, targetName);
  const legacyStat = await lstat(legacyPath).catch(() => null);
  if (!isPlainDirectory(legacyStat)) return null;
  if (legacyName === 'memory' && (await hasDotAgentsMemoryLayout(legacyPath))) return null;

  const targetStat = await lstat(targetPath).catch(() => null);
  if (!targetStat) {
    await rename(legacyPath, targetPath);
    return `${legacyName}->${targetName}`;
  }
  if (!isPlainDirectory(targetStat)) return null;

  await mergeDirectory(legacyPath, targetPath);
  await rmdir(legacyPath).catch(() => undefined);
  return `${legacyName}->${targetName}`;
}

async function runPluralMigrationUnlocked(root: string): Promise<{ migrated: string[] }> {
  const migrated: string[] = [];
  for (const [legacyName, targetName] of DOTAGENTS_PLURAL_MIGRATIONS) {
    const entry = await migrateSinglePluralDir(root, legacyName, targetName);
    if (entry) migrated.push(entry);
  }
  return { migrated };
}

/**
 * Safely migrates legacy singular `.agents/memory/` -> `.agents/memories/` and
 * `.agents/knowledge/` -> `.agents/knowledges/` with zero data loss:
 * - Atomic rename when only the legacy folder exists.
 * - Recursive merge when both exist, preserving distinct non-empty collisions as
 *   `<stem>.migrated-backup<ext>`.
 * - Removes empty legacy directories strictly bottom-up with `rmdir` (never `rm -rf`).
 */
export function migrateDotAgentsPluralDirs(agentsRoot: string): Promise<{ migrated: string[] }> {
  const canonical = resolve(agentsRoot);
  const previous = activeMigrations.get(canonical) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => runPluralMigrationUnlocked(canonical));
  const tracked = next.finally(() => {
    if (activeMigrations.get(canonical) === tracked) activeMigrations.delete(canonical);
  });
  activeMigrations.set(canonical, tracked);
  return next;
}

function migrateSinglePluralDirSync(canonical: string, legacyName: string, targetName: string): string | null {
  const legacyPath = join(canonical, legacyName);
  const targetPath = join(canonical, targetName);
  if (!isPlainDirectory(safeLstatSync(legacyPath))) return null;
  if (legacyName === 'memory' && hasDotAgentsMemoryLayoutSync(legacyPath)) return null;

  const targetStat = safeLstatSync(targetPath);
  if (!targetStat) {
    renameSync(legacyPath, targetPath);
    return `${legacyName}->${targetName}`;
  }
  if (!isPlainDirectory(targetStat)) return null;

  mergeDirectorySync(legacyPath, targetPath);
  try {
    rmdirSync(legacyPath);
  } catch {
    // Leave non-empty directories intact; never use rm -rf.
  }
  return `${legacyName}->${targetName}`;
}

/** Synchronous counterpart of {@link migrateDotAgentsPluralDirs} for sync call sites. */
export function migrateDotAgentsPluralDirsSync(agentsRoot: string): { migrated: string[] } {
  const canonical = resolve(agentsRoot);
  const migrated: string[] = [];
  for (const [legacyName, targetName] of DOTAGENTS_PLURAL_MIGRATIONS) {
    const entry = migrateSinglePluralDirSync(canonical, legacyName, targetName);
    if (entry) migrated.push(entry);
  }
  return { migrated };
}
