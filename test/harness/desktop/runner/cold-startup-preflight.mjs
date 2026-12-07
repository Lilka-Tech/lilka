import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

/** Narrow SC01 capability. Ordinary packaged runs continue to reject existing databases. */
export async function validateColdStartupDescriptor({ descriptor, environment, build }) {
  const d = descriptor;
  if (
    d?.version !== 1 ||
    d.kind !== 'sc01-populated-cold-v1' ||
    d.runId !== environment.runId ||
    d.sourceFingerprint !== build.sourceFingerprint ||
    d.root !== environment.root ||
    d.databasePath !== environment.env.LILKA_DATABASE_PATH ||
    d.endpointPolicy !== 'no-provider-or-network-config' ||
    d.firstPackagedLaunch !== true ||
    d.materializationBeforeLaunch !== 'absent' ||
    d.projectId !== null ||
    d.scope !== 'global' ||
    !['small', 'representative', 'large'].includes(d.profile)
  )
    throw Error('COLD_STARTUP_CAPABILITY_MISMATCH');
  const root = await realpath(environment.root),
    file = await realpath(d.databasePath),
    relative = path.relative(root, file),
    stat = await lstat(d.databasePath);
  if (
    root !== d.root ||
    file !== d.databasePath ||
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    !relative ||
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  )
    throw Error('COLD_STARTUP_DATABASE_OWNERSHIP');
  if (
    !Number.isSafeInteger(d.skillCount) ||
    d.skillCount < 1 ||
    d.skillCount > 2056 ||
    !Number.isSafeInteger(d.fileCount) ||
    d.fileCount < 1 ||
    d.fileCount > 16112 ||
    !Number.isSafeInteger(d.contentBytes) ||
    d.contentBytes < 1 ||
    d.contentBytes > 128 * 1024 * 1024 ||
    !Array.isArray(d.skillIds) ||
    d.skillIds.length !== d.skillCount ||
    new Set(d.skillIds).size !== d.skillCount ||
    !/^[a-f0-9]{64}$/.test(d.canonicalSha256)
  )
    throw Error('COLD_STARTUP_DATASET_BOUNDS');
  // No model/provider/account/config rows may hide an endpoint or credential in this seed.
  const { Database } = await import('bun:sqlite');
  const db = new Database(file, { readonly: true });
  try {
    db.exec('BEGIN');
    const tables = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 257").all();
    if (tables.length < 70 || tables.length > 256) throw Error('COLD_STARTUP_SCHEMA_BOUNDS');
    const allowed = new Set(['skill_entity', 'skill_file_entity']);
    for (const { name } of tables) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw Error('COLD_STARTUP_TABLE_NAME');
      if (!allowed.has(name) && db.query(`SELECT 1 FROM "${name}" LIMIT 1`).get()) throw Error(`COLD_STARTUP_UNREVIEWED_SEEDED_TABLE:${name}`);
    }
    const count = db.query('SELECT COUNT(*) AS n FROM skill_entity').get().n;
    const files = db.query('SELECT COUNT(*) AS n FROM skill_file_entity').get().n;
    if (count !== d.skillCount || files !== d.fileCount || db.query('SELECT 1 FROM skill_entity WHERE originProjectId IS NOT NULL LIMIT 1').get())
      throw Error('COLD_STARTUP_SCOPE_OR_COUNTS');
    db.exec('ROLLBACK');
  } finally {
    db.close();
  }
  return { ...d, preflight: { ownedRegularDatabase: true, unreviewedSeededTables: 0, networkConfigurationRows: 0, firstAppSpawnStillPending: true } };
}
