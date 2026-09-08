import { DataSource, TableColumn } from 'typeorm';

const MIGRATION_ID = '202609070001-personal-execution-traces';

/** Caller holds the SQLite write coordinator; bootstrap only, before runners start. */
export async function migratePersonalExecutionTraces(dataSource: DataSource): Promise<void> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  if (runner.isTransactionActive) throw new Error('Personal trace migration requires an outer transaction boundary');
  const foreignKeys = await runner.query('PRAGMA foreign_keys');
  try {
    // SQLite table reconstruction must not cascade-delete child journal rows.
    await runner.query('PRAGMA foreign_keys = OFF');
    await runner.startTransaction();
    await runner.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
    if ((await runner.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])).length) {
      await runner.commitTransaction();
      return;
    }
    const table = await runner.getTable('execution_trace_entity');
    if (!table) throw new Error('Execution trace schema is missing');
    const project = table.findColumnByName('projectId');
    if (!project) throw new Error('Execution trace project column is missing');
    const triggers: Array<{ name: string; sql: string }> = await runner.query(
      "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'execution_trace_entity' AND sql IS NOT NULL",
    );
    if (!project.isNullable) {
      const nullable = project.clone();
      nullable.isNullable = true;
      await runner.changeColumn(table, project, nullable);
    }
    const updated = await runner.getTable('execution_trace_entity');
    if (!updated?.findColumnByName('principalId')) {
      await runner.addColumn('execution_trace_entity', new TableColumn({ name: 'principalId', type: 'varchar', isNullable: true }));
    }
    for (const trigger of triggers) {
      if (!(await runner.query("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = ?", [trigger.name])).length) await runner.query(trigger.sql);
    }
    await runner.query('CREATE INDEX IF NOT EXISTS ix_execution_trace_principal_task ON execution_trace_entity(principalId, taskId)');
    if ((await runner.query('PRAGMA foreign_key_check')).length) throw new Error('Personal trace migration failed foreign key validation');
    await runner.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({ kind: 'structural', ownership: 'project-or-personal-principal' }),
    ]);
    await runner.commitTransaction();
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.query(`PRAGMA foreign_keys = ${foreignKeys[0]?.foreign_keys ? 'ON' : 'OFF'}`);
    await runner.release();
  }
}
