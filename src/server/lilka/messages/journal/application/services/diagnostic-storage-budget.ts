import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
export const DIAGNOSTIC_STORAGE_MIGRATION_ID = '202610210004-diagnostic-storage-budget';
export class DiagnosticStorageQuotaError extends Error {
  readonly code = 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED';
  constructor() {
    super('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
  }
}
export function isDiagnosticStorageQuotaError(error: unknown) {
  return error instanceof DiagnosticStorageQuotaError || String(error instanceof Error ? error.message : error).includes('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
}
export function diagnosticStorageLimits(env: Record<string, string | undefined> = process.env) {
  const read = (name: string, fallback: number) => {
    const value = env[name] === undefined ? fallback : Number(env[name]);
    if (!Number.isSafeInteger(value) || value < 1) throw Error(`DIAGNOSTIC_STORAGE_INVALID_LIMIT:${name}`);
    return value;
  };
  return {
    bytes: read('LILKA_DIAGNOSTIC_MAX_BYTES', 256 * 1024 * 1024),
    rows: read('LILKA_DIAGNOSTIC_MAX_ROWS', 1000000),
  };
}
const requiredTables = {
  execution_trace_entity: ['metadata'],
  execution_model_call_entity: ['usage'],
  trace_event_entity: ['payload', 'redactionMetadata'],
  response_part_batch_entity: ['body'],
} as const;
const q = (name: string) => '"' + name.replaceAll('"', '""') + '"';
const length = (alias: string, column: string) => `length(CAST(COALESCE(${alias}${q(column)},'') AS BLOB))`;
const terminal = (alias: string, columns: readonly string[]) =>
  `((${alias}type IN ('execution.completed','execution.failed','execution.cancelled','execution.abandoned') AND ${alias}modelCallId IS NULL) OR (${alias}type IN ('model.response.completed','model.response.failed','model.response.cancelled','model.response.abandoned','model.response.compacted','lilka.generation.preparation.completed','lilka.generation.preparation.failed','lilka.generation.preparation.cancelled','lilka.generation.preparation.abandoned','lilka.generation.preparation.compacted') AND ${alias}modelCallId IS NOT NULL)) AND (${length(alias, 'payload')}+${length(alias, 'redactionMetadata')})<=1024 AND (256+${columns.map((column) => length(alias, column)).join('+')})<=4096`;
function cost(table: string, columns: readonly string[], alias = '', rowColumns = columns) {
  const normal = `(256+${columns.map((column) => length(alias, column)).join('+')})`;
  return table === 'trace_event_entity'
    ? `CASE WHEN ${terminal(alias, rowColumns)} THEN 0 ELSE ${normal} END`
    : table === 'execution_trace_entity' || table === 'execution_model_call_entity'
      ? `(${normal}+4096)`
      : normal;
}
function rows(table: string, columns: readonly string[], alias = '', rowColumns = columns) {
  return table === 'trace_event_entity'
    ? `CASE WHEN ${terminal(alias, rowColumns)} THEN 0 ELSE 1 END`
    : table === 'execution_trace_entity' || table === 'execution_model_call_entity'
      ? '2'
      : '1';
}
type BudgetColumn = { name: string; type: string };
function classifyColumns(columns: BudgetColumn[]) {
  const fixed = columns
    .filter(
      (column) =>
        [
          'id',
          'messageId',
          'traceId',
          'executionId',
          'modelCallId',
          'projectId',
          'principalId',
          'agencyId',
          'taskId',
          'taskStepId',
          'spanId',
          'parentSpanId',
          'actorId',
          'attemptId',
          'stepId',
          'stepVisitId',
        ].includes(column.name) ||
        column.name === 'status' ||
        /At$/.test(column.name) ||
        /INT|REAL|FLOAT|BOOL/i.test(column.type),
    )
    .map((column) => column.name);
  return {
    columns: columns.filter((column) => !fixed.includes(column.name)).map((column) => column.name),
    fixed,
  };
}
/** Only migration005 may reconcile these exact additive private columns. All
 * other ledger/schema drift remains fail-closed. Called within its schema TX. */
export async function reconcileCanonicalTranscriptBudget(db: DataSource): Promise<void> {
  if (db.options.type !== 'sqlite') return;
  await runSerializedTransaction(db, async (manager) => {
    if (!(await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='diagnostic_storage_accounted_table'")).length) return;
    const table = 'response_part_batch_entity';
    const [accounted] = await manager.query(
      'SELECT CASE WHEN length(CAST(columnSignature AS BLOB))<=65536 THEN columnSignature END columnSignature FROM diagnostic_storage_accounted_table WHERE tableName=?',
      [table],
    );
    if (!accounted) return;
    const [shape] = await manager.query(
      'SELECT count(*) count,coalesce(max(length(CAST(name AS BLOB))),0) names,coalesce(max(length(CAST(type AS BLOB))),0) types FROM pragma_table_info(?)',
      [table],
    );
    if (shape.count > 128 || shape.names > 256 || shape.types > 64) throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');
    const columns: BudgetColumn[] = await manager.query(`PRAGMA table_info(${q(table)})`);
    const current = classifyColumns(columns),
      signature = JSON.stringify(current);
    if (accounted.columnSignature === signature) return;
    const added = new Map([
      ['canonicalBody', 'TEXT'],
      ['canonicalDigest', 'VARCHAR'],
      ['canonicalByteLength', 'INTEGER'],
    ]);
    for (const [name, type] of added) {
      const column = columns.find((value) => value.name === name);
      if (!column || column.type.toUpperCase() !== type) throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');
    }
    const legacy = classifyColumns(columns.filter((column) => !added.has(column.name)));
    if (accounted.columnSignature !== JSON.stringify(legacy)) throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');
    const [usage] = await manager.query('SELECT usedBytes,usedRows,maxBytes,maxRows FROM diagnostic_storage_budget WHERE id=1');
    const [delta] = await manager.query(`SELECT COALESCE(SUM(${length('', 'canonicalBody')}+${length('', 'canonicalDigest')}),0) bytes FROM ${q(table)}`);
    if (
      !usage ||
      ![usage.usedBytes, usage.usedRows, usage.maxBytes, usage.maxRows, delta.bytes, usage.usedBytes + delta.bytes].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      )
    )
      throw Error('DIAGNOSTIC_STORAGE_COUNTER_INVALID');
    await manager.query('UPDATE diagnostic_storage_budget SET usedBytes=usedBytes+? WHERE id=1', [delta.bytes]);
    await manager.query('UPDATE diagnostic_storage_accounted_table SET columnSignature=? WHERE tableName=?', [signature, table]);
    for (const operation of ['insert', 'update', 'delete']) await manager.query(`DROP TRIGGER IF EXISTS ${q(`lilka_budget_${table}_${operation}`)}`);
    for (const operation of ['INSERT', 'UPDATE']) await manager.query(`DROP TRIGGER IF EXISTS ${q(`lilka_budget_fixed_${table}_${operation}`)}`);
    await migrateDiagnosticStorageBudget(db, {
      bytes: usage.maxBytes,
      rows: usage.maxRows,
    });
  });
}
/** Logical payload+row accounting. Each trace/model pre-reserves a bounded unique terminal control. No automatic purge. */
export async function migrateDiagnosticStorageBudget(db: DataSource, limits = diagnosticStorageLimits()) {
  if (db.options.type !== 'sqlite') return { installed: false, reason: 'non-sqlite' };
  return runSerializedTransaction(db, async (manager) => {
    for (const table of Object.keys(requiredTables)) {
      const found = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table]);
      if (!found.length) return { installed: false, reason: 'partial-diagnostic-schema' };
    }
    const tables: Record<string, readonly string[]> = { ...requiredTables };
    for (const table of ['context_snapshot_entity', 'context_snapshot_body_entity'])
      if ((await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])).length) tables[table] = [];
    const allColumns: Record<string, string[]> = {},
      fixedColumns: Record<string, string[]> = {},
      rowColumns: Record<string, string[]> = {};
    for (const table of Object.keys(tables)) {
      const columns = await manager.query(`PRAGMA table_info(${q(table)})`);
      rowColumns[table] = columns.map((column: { name: string }) => column.name);
      const classification = classifyColumns(columns);
      fixedColumns[table] = classification.fixed;
      allColumns[table] = classification.columns;
    }
    await manager.query(
      'CREATE TABLE IF NOT EXISTS diagnostic_storage_budget(id INTEGER PRIMARY KEY CHECK(id=1),usedBytes INTEGER NOT NULL,usedRows INTEGER NOT NULL,maxBytes INTEGER NOT NULL,maxRows INTEGER NOT NULL)',
    );
    await manager.query('INSERT OR IGNORE INTO diagnostic_storage_budget VALUES(1,0,0,?,?)', [limits.bytes, limits.rows]);
    await manager.query('UPDATE diagnostic_storage_budget SET maxBytes=?,maxRows=? WHERE id=1', [limits.bytes, limits.rows]);
    await manager.query('CREATE TABLE IF NOT EXISTS diagnostic_storage_accounted_table(tableName TEXT PRIMARY KEY,columnSignature TEXT NOT NULL)');
    for (const [table, columns] of Object.entries(allColumns)) {
      const [accounted] = await manager.query('SELECT tableName,columnSignature FROM diagnostic_storage_accounted_table WHERE tableName=?', [table]);
      const signature = JSON.stringify({ columns, fixed: fixedColumns[table] });
      if (accounted && accounted.columnSignature !== signature) throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');
      if (!accounted) {
        const [row] = await manager.query(
          `SELECT COALESCE(SUM(${cost(table, columns, '', rowColumns[table])}),0) AS bytes,COALESCE(SUM(${rows(table, columns, '', rowColumns[table])}),0) AS count FROM ${q(table)}`,
        );
        await manager.query('UPDATE diagnostic_storage_budget SET usedBytes=usedBytes+?,usedRows=usedRows+? WHERE id=1', [
          Number(row.bytes),
          Number(row.count),
        ]);
        await manager.query('INSERT INTO diagnostic_storage_accounted_table VALUES(?,?)', [table, signature]);
      }
      const next = cost(table, columns, 'NEW.', rowColumns[table]),
        old = cost(table, columns, 'OLD.', rowColumns[table]),
        nextRows = rows(table, columns, 'NEW.', rowColumns[table]),
        oldRows = rows(table, columns, 'OLD.', rowColumns[table]);
      for (const operation of ['INSERT', 'UPDATE'])
        if (fixedColumns[table].length)
          await manager.query(
            `CREATE TRIGGER IF NOT EXISTS ${q(`lilka_budget_fixed_${table}_${operation}`)} BEFORE ${operation} ON ${q(table)} BEGIN SELECT CASE WHEN ${fixedColumns[table].map((column) => `${length('NEW.', column)}>64`).join(' OR ')} THEN RAISE(ABORT,'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED') END;END`,
          );
      for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
        const delta = operation === 'INSERT' ? `(${next})` : operation === 'DELETE' ? `-(${old})` : `((${next})-(${old}))`,
          deltaRows = operation === 'INSERT' ? `(${nextRows})` : operation === 'DELETE' ? `-(${oldRows})` : `((${nextRows})-(${oldRows}))`;
        const trigger = q(`lilka_budget_${table}_${operation.toLowerCase()}`);
        await manager.query(`CREATE TRIGGER IF NOT EXISTS ${trigger} BEFORE ${operation} ON ${q(table)} BEGIN
     SELECT CASE WHEN ((${delta})>0 AND (SELECT usedBytes+(${delta})>maxBytes FROM diagnostic_storage_budget WHERE id=1)) OR ((${deltaRows})>0 AND (SELECT usedRows+(${deltaRows})>maxRows FROM diagnostic_storage_budget WHERE id=1)) THEN RAISE(ABORT,'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED') END;
     UPDATE diagnostic_storage_budget SET usedBytes=usedBytes+(${delta}),usedRows=usedRows+(${deltaRows}) WHERE id=1;
    END`);
      }
    }
    for (const owner of ['execution_trace_entity', 'execution_model_call_entity'])
      await manager.query(
        `CREATE TRIGGER IF NOT EXISTS ${q('lilka_budget_owner_delete_' + owner)} BEFORE DELETE ON ${q(owner)} WHEN EXISTS(SELECT 1 FROM trace_event_entity WHERE ${owner === 'execution_trace_entity' ? 'traceId=OLD.id' : 'modelCallId=OLD.id'}) BEGIN SELECT RAISE(ABORT,'DIAGNOSTIC_STORAGE_DEPENDENTS_REMAIN');END`,
      );

    // Reserved controls are bounded to one per real lifecycle; ordinary payload cannot impersonate unlimited free rows.
    for (const operation of ['INSERT', 'UPDATE'])
      await manager.query(`CREATE TRIGGER IF NOT EXISTS lilka_budget_terminal_owner_${operation.toLowerCase()} BEFORE ${operation} ON trace_event_entity WHEN ${terminal('NEW.', rowColumns.trace_event_entity)} BEGIN
   SELECT CASE WHEN (NEW.modelCallId IS NULL AND (NOT EXISTS(SELECT 1 FROM execution_trace_entity WHERE id=NEW.traceId) OR EXISTS(SELECT 1 FROM trace_event_entity WHERE id<>NEW.id AND traceId=NEW.traceId AND modelCallId IS NULL AND type IN ('execution.completed','execution.failed','execution.cancelled','execution.abandoned')))) OR (NEW.modelCallId IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM execution_model_call_entity WHERE id=NEW.modelCallId AND executionId=NEW.traceId) OR EXISTS(SELECT 1 FROM trace_event_entity WHERE id<>NEW.id AND modelCallId=NEW.modelCallId AND type IN ('model.response.completed','model.response.failed','model.response.cancelled','model.response.abandoned','model.response.compacted','lilka.generation.preparation.completed','lilka.generation.preparation.failed','lilka.generation.preparation.cancelled','lilka.generation.preparation.abandoned','lilka.generation.preparation.compacted')))) THEN RAISE(ABORT,'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED') END;
  END`);
    await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration(id varchar PRIMARY KEY NOT NULL,appliedAt datetime NOT NULL,metadata text)');
    await manager.query('INSERT OR IGNORE INTO lilka_schema_migration VALUES(?,CURRENT_TIMESTAMP,?)', [
      DIAGNOSTIC_STORAGE_MIGRATION_ID,
      JSON.stringify({
        kind: 'diagnostic-logical-storage-budget',
        defaultBytes: 256 * 1024 * 1024,
        defaultRows: 1000000,
        terminalReserveBytesPerLifecycle: 4096,
        physicalFileQuota: false,
      }),
    ]);
    return { installed: true };
  });
}
export async function diagnosticStorageUsage(manager: EntityManager) {
  const [row] = await manager.query('SELECT * FROM diagnostic_storage_budget WHERE id=1');
  return row;
}
