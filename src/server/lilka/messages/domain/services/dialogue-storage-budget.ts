import type { EntityManager } from 'typeorm';

export const DIALOGUE_STORAGE_MAX_BYTES = 64 * 1024 * 1024;
export const DIALOGUE_STORAGE_MAX_ROWS = 100000;
export class DialogueStorageQuotaError extends Error {
  readonly code = 'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED';
  constructor() {
    super('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
  }
}
export function isDialogueStorageQuotaError(error: unknown): boolean {
  return (
    error instanceof DialogueStorageQuotaError ||
    String(error instanceof Error ? error.message : error).includes('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED')
  );
}
type Limits = { bytes?: number; rows?: number };
const table = 'subagent_dialogue_storage_budget';
const definitions = {
  subagent_dialogue_record: ['questionId', 'runId', 'subagentId', 'state', 'payload', 'outcome'],
  subagent_dialogue_context_budget: ['runId', 'bytes'],
} as const;
const len = (alias: string, field: string) => `length(CAST(COALESCE(${alias}."${field}",'') AS BLOB))`;
function cost(name: string, alias: string) {
  return name === 'subagent_dialogue_record'
    ? `(256+${len(alias, 'questionId')}+${len(alias, 'runId')}+${len(alias, 'subagentId')}+${len(alias, 'payload')}+MAX(128,${len(alias, 'outcome')}))`
    : // bytes is a numeric reference counter, not a stored copy of context content.
      `(264+${len(alias, 'runId')})`;
}
function valid(name: string, alias: string) {
  return name === 'subagent_dialogue_record'
    ? `(typeof(${alias}.questionId)='text' AND typeof(${alias}.runId)='text' AND typeof(${alias}.subagentId)='text' AND typeof(${alias}.payload)='text' AND ((${alias}.state='pending' AND ${alias}.outcome IS NULL) OR (${alias}.state IN ('answered','cancelled','error') AND typeof(${alias}.outcome)='text')))`
    : `(typeof(${alias}.runId)='text' AND typeof(${alias}.bytes)='integer' AND ${alias}.bytes>=0)`;
}
const invariant = `typeof(usedBytes)='integer' AND usedBytes BETWEEN 0 AND 9007199254740991 AND typeof(usedRows)='integer' AND usedRows BETWEEN 0 AND 9007199254740991 AND typeof(maxBytes)='integer' AND maxBytes BETWEEN 1 AND ${DIALOGUE_STORAGE_MAX_BYTES} AND typeof(maxRows)='integer' AND maxRows BETWEEN 1 AND ${DIALOGUE_STORAGE_MAX_ROWS}`;
const guard = `SELECT CASE WHEN (SELECT COUNT(*) FROM ${table} WHERE id=1 AND ${invariant})<>1 THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID') END;`;
const triggerName = (name: string, operation: string) => `lilka_dialogue_${name}_${operation}`;

/** Logical storage quota, not SQLite/WAL/file size. Caller must own the serialized transaction. */
export async function ensureDialogueStorageBudget(manager: EntityManager, options: Limits = {}): Promise<void> {
  if (!manager.queryRunner?.isTransactionActive) throw new Error('SUBAGENT_DIALOGUE_STORAGE_TRANSACTION_REQUIRED');
  const configured = {
    bytes:
      options.bytes ??
      (process.env.LILKA_DIALOGUE_STORAGE_MAX_BYTES === undefined ? undefined : Number(process.env.LILKA_DIALOGUE_STORAGE_MAX_BYTES)),
    rows:
      options.rows ?? (process.env.LILKA_DIALOGUE_STORAGE_MAX_ROWS === undefined ? undefined : Number(process.env.LILKA_DIALOGUE_STORAGE_MAX_ROWS)),
  };
  for (const [key, ceiling] of [
    ['bytes', DIALOGUE_STORAGE_MAX_BYTES],
    ['rows', DIALOGUE_STORAGE_MAX_ROWS],
  ] as const) {
    const value = configured[key];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1 || value > ceiling))
      throw new Error('SUBAGENT_DIALOGUE_STORAGE_INVALID_LIMIT');
  }
  await manager.query(
    'CREATE TABLE IF NOT EXISTS subagent_dialogue_record(questionId TEXT PRIMARY KEY,runId TEXT NOT NULL,subagentId TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL,outcome TEXT)',
  );
  await manager.query('CREATE TABLE IF NOT EXISTS subagent_dialogue_context_budget(runId TEXT PRIMARY KEY,bytes INTEGER NOT NULL)');
  await manager.query('CREATE INDEX IF NOT EXISTS IDX_subagent_dialogue_run ON subagent_dialogue_record(runId)');
  await manager.query("CREATE INDEX IF NOT EXISTS IDX_subagent_dialogue_pending ON subagent_dialogue_record(questionId) WHERE state='pending' AND outcome IS NULL");
  for (const [name, columns] of Object.entries(definitions)) {
    const actual = await manager.query(`PRAGMA table_info("${name}")`);
    const expected: readonly string[] = columns;
    if (actual.length !== columns.length || actual.some((column: { name: string }) => !expected.includes(column.name)))
      throw new Error('SUBAGENT_DIALOGUE_STORAGE_SCHEMA_CHANGED');
  }
  const [exists] = await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [table]);
  if (!exists) {
    await manager.query(
      `CREATE TABLE ${table}(id INTEGER PRIMARY KEY CHECK(id=1),usedBytes INTEGER NOT NULL CHECK(usedBytes>=0),usedRows INTEGER NOT NULL CHECK(usedRows>=0),maxBytes INTEGER NOT NULL,maxRows INTEGER NOT NULL,version INTEGER NOT NULL)`,
    );
    let usedBytes = 0,
      usedRows = 0;
    for (const name of Object.keys(definitions)) {
      const [row] = await manager.query(
        `SELECT COALESCE(SUM(${cost(name, 'r')}),0) AS bytes,COUNT(*) AS count,COALESCE(SUM(CASE WHEN ${valid(name, 'r')} THEN 0 ELSE 1 END),0) AS invalid FROM "${name}" r`,
      );
      if (row.invalid || !Number.isSafeInteger(row.bytes) || !Number.isSafeInteger(row.count))
        throw new Error('SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID');
      usedBytes += row.bytes;
      usedRows += row.count;
    }
    await manager.query(`INSERT INTO ${table} VALUES(1,?,?,?,?,1)`, [
      usedBytes,
      usedRows,
      configured.bytes ?? DIALOGUE_STORAGE_MAX_BYTES,
      configured.rows ?? DIALOGUE_STORAGE_MAX_ROWS,
    ]);
    await manager.query(
      'CREATE TABLE subagent_dialogue_storage_row(tableName TEXT NOT NULL,rowKey TEXT NOT NULL,bytes INTEGER NOT NULL CHECK(bytes>=0),PRIMARY KEY(tableName,rowKey))',
    );
    for (const name of Object.keys(definitions)) {
      const key = name === 'subagent_dialogue_record' ? 'questionId' : 'runId';
      await manager.query(`INSERT INTO subagent_dialogue_storage_row SELECT '${name}',r.${key},${cost(name, 'r')} FROM "${name}" r`);
      const next = cost(name, 'NEW'),
        old = cost(name, 'OLD');
      const held = (alias: string) =>
        `COALESCE((SELECT bytes FROM subagent_dialogue_storage_row WHERE tableName='${name}' AND rowKey=${alias}.${key}),0)`;
      const present = (alias: string) => `EXISTS(SELECT 1 FROM subagent_dialogue_storage_row WHERE tableName='${name}' AND rowKey=${alias}.${key})`;
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'insert_guard')}" BEFORE INSERT ON "${name}" BEGIN ${guard}
        SELECT CASE WHEN NOT ${valid(name, 'NEW')} THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_ROW_INVALID') END;
        SELECT CASE WHEN CAST(${present('NEW')} AS INTEGER)<>EXISTS(SELECT 1 FROM "${name}" WHERE ${key}=NEW.${key}) OR ${held('NEW')}<>COALESCE((SELECT ${cost(name, 'r')} FROM "${name}" r WHERE r.${key}=NEW.${key}),0) THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID') END;
        SELECT CASE WHEN (${next}>${held('NEW')} AND (SELECT usedBytes+${next}-${held('NEW')}>maxBytes FROM ${table} WHERE id=1)) OR (NOT ${present('NEW')} AND (SELECT usedRows+1>maxRows FROM ${table} WHERE id=1)) THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED') END; END`);
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'insert')}" AFTER INSERT ON "${name}" BEGIN
        UPDATE ${table} SET usedBytes=usedBytes+${next}-${held('NEW')},usedRows=usedRows+1-CAST(${present('NEW')} AS INTEGER) WHERE id=1;
        INSERT OR REPLACE INTO subagent_dialogue_storage_row VALUES('${name}',NEW.${key},${next}); END`);
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'update_guard')}" BEFORE UPDATE ON "${name}" BEGIN ${guard}
        SELECT CASE WHEN NOT ${valid(name, 'NEW')} THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_ROW_INVALID') END;
        SELECT CASE WHEN ${held('OLD')}<>${old} OR (SELECT usedBytes<${old} OR usedRows<1 FROM ${table} WHERE id=1) THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID') END;
        SELECT CASE WHEN ${next}>${old} AND (SELECT usedBytes+${next}-${old}>maxBytes FROM ${table} WHERE id=1) THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED') END; END`);
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'update')}" AFTER UPDATE ON "${name}" BEGIN
        UPDATE ${table} SET usedBytes=usedBytes+${next}-${old} WHERE id=1;
        DELETE FROM subagent_dialogue_storage_row WHERE tableName='${name}' AND rowKey=OLD.${key};
        INSERT INTO subagent_dialogue_storage_row VALUES('${name}',NEW.${key},${next}); END`);
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'delete_guard')}" BEFORE DELETE ON "${name}" BEGIN ${guard}
        SELECT CASE WHEN ${held('OLD')}<>${old} OR (SELECT usedBytes<${old} OR usedRows<1 FROM ${table} WHERE id=1) THEN RAISE(ABORT,'SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID') END; END`);
      await manager.query(`CREATE TRIGGER "${triggerName(name, 'delete')}" AFTER DELETE ON "${name}" BEGIN
        UPDATE ${table} SET usedBytes=usedBytes-${old},usedRows=usedRows-1 WHERE id=1;
        DELETE FROM subagent_dialogue_storage_row WHERE tableName='${name}' AND rowKey=OLD.${key}; END`);
    }
  }
  const [ledger] = await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='subagent_dialogue_storage_row'");
  if (!ledger) throw new Error('SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID');
  const [row] = await manager.query(`SELECT *,(${invariant}) AS valid FROM ${table} WHERE id=1`);
  if (!row || !row.valid || row.version !== 1) throw new Error('SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID');
  for (const name of Object.keys(definitions))
    for (const operation of ['insert_guard', 'insert', 'update_guard', 'update', 'delete_guard', 'delete']) {
      const [trigger] = await manager.query("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?", [triggerName(name, operation)]);
      if (!trigger) throw new Error('SUBAGENT_DIALOGUE_STORAGE_TRIGGER_MISSING');
    }
  if (configured.bytes !== undefined || configured.rows !== undefined)
    await manager.query(`UPDATE ${table} SET maxBytes=?,maxRows=? WHERE id=1`, [configured.bytes ?? row.maxBytes, configured.rows ?? row.maxRows]);
}

export async function dialogueStorageUsage(
  manager: EntityManager,
): Promise<{ usedBytes: number; usedRows: number; maxBytes: number; maxRows: number } | null> {
  const [exists] = await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [table]);
  if (!exists) return null;
  const [row] = await manager.query(`SELECT usedBytes,usedRows,maxBytes,maxRows,(${invariant}) AS valid FROM ${table} WHERE id=1`);
  if (!row?.valid) throw new Error('SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID');
  return { usedBytes: row.usedBytes, usedRows: row.usedRows, maxBytes: row.maxBytes, maxRows: row.maxRows };
}
