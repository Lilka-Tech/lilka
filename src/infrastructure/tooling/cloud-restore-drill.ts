import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

async function main(): Promise<void> {
  const target = process.env.LILKA_RESTORE_TARGET_URL ?? '';
  const backup = process.env.LILKA_BACKUP_PATH ?? '';
  const evidenceDir = resolve(process.env.LILKA_DRILL_EVIDENCE_DIR ?? 'artifacts/restore-drills');
  if (!target || !backup) throw new Error('LILKA_RESTORE_TARGET_URL and LILKA_BACKUP_PATH are required');
  if (process.env.LILKA_RESTORE_ACK !== 'isolated-non-production') throw new Error('LILKA_RESTORE_ACK=isolated-non-production is required');
  const databaseName = new URL(target).pathname.slice(1);
  if (!/(restore|drill)/i.test(databaseName)) throw new Error('Refusing restore: target database name must contain restore or drill');
  if (target === process.env.DATABASE_URL) throw new Error('Refusing restore into the active application database');
  const backupPath = resolve(backup);
  if (!(await stat(backupPath)).isFile()) throw new Error('Backup path must be a regular file');
  const checksum = createHash('sha256')
    .update(await readFile(backupPath))
    .digest('hex');

  const startedAt = new Date();
  const validate = Bun.spawn(['pg_restore', '--list', backupPath], { stdout: 'ignore', stderr: 'pipe' });
  const validationExitCode = await validate.exited;
  const validationError = await new Response(validate.stderr).text();
  if (validationExitCode !== 0) throw new Error(`Backup validation failed: ${validationError.slice(-1000)}`);
  const restore = Bun.spawn(['pg_restore', '--clean', '--if-exists', '--no-owner', '--exit-on-error', '--dbname', target, backupPath], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const exitCode = await restore.exited;
  const stderr = await new Response(restore.stderr).text();
  const finishedAt = new Date();
  await mkdir(evidenceDir, { recursive: true });
  const evidence = {
    kind: 'postgres-restore-drill',
    targetDatabase: databaseName,
    backup: backupPath,
    backupSha256: checksum,
    validationExitCode,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    exitCode,
    stderr: stderr.slice(-4000),
  };
  const evidencePath = resolve(evidenceDir, `${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(evidencePath, JSON.stringify(evidence, null, 2));
  if (exitCode !== 0) throw new Error(`Restore drill failed; evidence: ${evidencePath}`);
  process.stdout.write(`${evidencePath}\n`);
}

void main();
