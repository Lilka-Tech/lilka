import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ADDITIVE_INDEXES = [
  ['IDX_skill_file_entity_skillId', 'skill_file_entity', 'skillId'],
  ['IDX_message_conversation_created_id', 'message_entity', 'conversationId,createdAt,id'],
  ['IDX_message_task_created_id', 'message_entity', 'taskId,createdAt,id'],
  ['IDX_message_conversation_context_created', 'message_entity', 'conversationId,contextExcluded,createdAt,id'],
  ['IDX_response_part_batch_eventId', 'response_part_batch_entity', 'eventId'],
];
const directory = fileURLToPath(new URL('./legacy-20261021/', import.meta.url));
export async function loadLegacySchemaManifest() {
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  for (const source of manifest.sources) {
    const bytes = await readFile(path.join(directory, source.snapshotFile));
    if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw Error('LEGACY_SOURCE_SNAPSHOT_HASH_MISMATCH');
  }
  for (const variant of manifest.variants) {
    const bytes = await readFile(path.join(directory, variant.path));
    if (createHash('sha256').update(bytes).digest('hex') !== variant.sha256) throw Error('LEGACY_SQL_SNAPSHOT_HASH_MISMATCH');
  }
  return manifest;
}
export async function assertPrivateDatabase(databasePath, dataRoot) {
  const root = await realpath(dataRoot),
    actual = await realpath(databasePath),
    relative = path.relative(root, actual),
    stat = await lstat(databasePath);
  if (!stat.isFile() || stat.isSymbolicLink() || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw Error('SCHEMA_FIXTURE_PRIVATE_DATABASE_REQUIRED');
  return actual;
}
export function canonicalMigrationRows(db) {
  const out = {};
  for (const table of ['skill_file_entity', 'message_entity', 'response_part_batch_entity']) {
    const hash = createHash('sha256');
    let rows = 0;
    for (const row of db.query(`SELECT * FROM "${table}" ORDER BY id`).iterate()) {
      hash.update(JSON.stringify(row)).update('\n');
      rows++;
    }
    out[table] = { rows, sha256: hash.digest('hex') };
  }
  return out;
}
export function migrationIndexSnapshot(db) {
  return ADDITIVE_INDEXES.map(([name, table]) => ({
    name,
    table,
    present: Boolean(db.query("SELECT name FROM sqlite_master WHERE type='index' AND name=? AND tbl_name=?").get(name, table)),
  }));
}
/** Explicit test-only transform of an already-fresh full app DB after supervisor stop. Not a complete legacy schema. */
export async function prepareStoppedAdditiveIndexFixture({ databasePath, dataRoot, signal = undefined, variant = 'original-index-layout' }) {
  if (!['original-index-layout', 'partial-index-upgrade', 'already-indexed'].includes(variant)) throw Error('PACKAGED_LEGACY_VARIANT_NOT_SUPPORTED');
  signal?.throwIfAborted();
  await assertPrivateDatabase(databasePath, dataRoot);
  const manifest = await loadLegacySchemaManifest();
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { create: false, readwrite: true });
  try {
    const before = canonicalMigrationRows(db);
    const indexesBefore = migrationIndexSnapshot(db);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [name] of ADDITIVE_INDEXES)
        if (variant === 'original-index-layout' || (variant === 'partial-index-upgrade' && name !== 'IDX_skill_file_entity_skillId'))
          db.exec(`DROP INDEX IF EXISTS "${name}"`);
      if (variant !== 'already-indexed')
        db.query('DELETE FROM lilka_schema_migration WHERE id IN (?,?)').run('202610210001-skill-file-lookup', '202610210003-execution-replay-event-lookup');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    const after = canonicalMigrationRows(db);
    if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('LEGACY_FIXTURE_CHANGED_CANONICAL_DATA');
    const integrity = db.query('PRAGMA integrity_check').get();
    if (Object.values(integrity ?? {})[0] !== 'ok') throw Error('LEGACY_FIXTURE_SQLITE_INTEGRITY');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return {
      fixtureId: manifest.id,
      variant,
      kind: 'additive-index-layout-only',
      sourceFingerprint: manifest.sourceFingerprint,
      before,
      after,
      indexesBefore,
      indexesPrepared: migrationIndexSnapshot(db),
      synchronizeOverride: false,
      personalDatabase: false,
    };
  } finally {
    db.close();
  }
}
export async function readMigrationOracle(databasePath, dataRoot) {
  await assertPrivateDatabase(databasePath, dataRoot);
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return {
      canonical: canonicalMigrationRows(db),
      indexes: migrationIndexSnapshot(db),
      migrations: db
        .query('SELECT id,appliedAt,metadata FROM lilka_schema_migration WHERE id IN (?,?) ORDER BY id')
        .all('202610210001-skill-file-lookup', '202610210003-execution-replay-event-lookup'),
    };
  } finally {
    db.close();
  }
}

export async function readDiagnosticStorageOracle(databasePath, dataRoot) {
  await assertPrivateDatabase(databasePath, dataRoot);
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const migration = db.query('SELECT id,metadata FROM lilka_schema_migration WHERE id=?').get('202610210004-diagnostic-storage-budget');
    if (!migration) throw Error('DIAGNOSTIC_STORAGE_MIGRATION_MISSING');
    const budget = db.query('SELECT usedBytes,usedRows,maxBytes,maxRows FROM diagnostic_storage_budget WHERE id=1').get();
    const tables = db
      .query('SELECT tableName FROM diagnostic_storage_accounted_table ORDER BY tableName')
      .all()
      .map((row) => row.tableName);
    const expected = [
      'context_snapshot_body_entity',
      'context_snapshot_entity',
      'execution_model_call_entity',
      'execution_trace_entity',
      'response_part_batch_entity',
      'trace_event_entity',
    ];
    if (expected.some((name) => !tables.includes(name))) throw Error('DIAGNOSTIC_STORAGE_FULL_APP_COVERAGE_MISSING');
    return { migration, budget, tables, physicalFileQuota: false };
  } finally {
    db.close();
  }
}
