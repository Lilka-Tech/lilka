import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID } from './execution-sequence-migration.seed';

export const AGENT_TOPOLOGY_REMOVAL_MIGRATION_ID = '202609220002-remove-agent-cognitive-topology';
export const REMOVED_AGENT_TOPOLOGY_COLUMNS = [
  'cognitivePolicy',
  'runtimeProfile',
  'runtimeBehaviorOverrides',
  'executionStrategy',
  'decisionModelId',
  'decisionMode',
  'decisionPolicy',
] as const;

function splitDefinitions(input: string): string[] {
  const definitions: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (quote) {
      if (character === quote && input[index - 1] !== '\\') quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === '`' || character === '[') {
      quote = character === '[' ? ']' : character;
      continue;
    }
    if (character === '(') depth++;
    else if (character === ')') depth--;
    else if (character === ',' && depth === 0) {
      definitions.push(input.slice(start, index).trim());
      start = index + 1;
    }
  }
  definitions.push(input.slice(start).trim());
  return definitions;
}

export function rebuildCreateTableSql(createSql: string, temporaryTable: string): string {
  const open = createSql.indexOf('(');
  const close = createSql.lastIndexOf(')');
  if (open < 0 || close <= open) throw new Error('Invalid agent_entity CREATE TABLE statement');
  const removed = new Set<string>(REMOVED_AGENT_TOPOLOGY_COLUMNS);
  const definitions = splitDefinitions(createSql.slice(open + 1, close)).filter((definition) => {
    const column = definition.match(/^\s*(?:"|`|\[)?([A-Za-z0-9_]+)/)?.[1];
    if (column && removed.has(column)) return false;
    return !REMOVED_AGENT_TOPOLOGY_COLUMNS.some((name) => new RegExp(`(?:^|[^A-Za-z0-9_])${name}(?:$|[^A-Za-z0-9_])`).test(definition));
  });
  return `CREATE TABLE "${temporaryTable}" (${definitions.join(', ')})`;
}

@Injectable()
export class AgentTopologyRemovalMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async runPostListenBootstrap(): Promise<void> {
    const columns = (await this.dataSource.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    const removedColumns = columns.filter(({ name }) => (REMOVED_AGENT_TOPOLOGY_COLUMNS as readonly string[]).includes(name));
    if (columns.length === 0 || removedColumns.length === 0) return;

    const provenance = (await this.dataSource.query('SELECT metadata FROM lilka_schema_migration WHERE id = ?', [
      AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID,
    ])) as Array<{ metadata: string }>;
    if (provenance.length !== 1) throw new Error('Agent topology removal requires completed runtime migration provenance');

    // SQLite ignores foreign_keys changes inside a transaction. Hold the write slot
    // across disable/rebuild/restore; otherwise dropping agent_entity while it is
    // referenced by child tables' foreign keys fails with SQLITE_CONSTRAINT.
    await serializeDataSourceWrite(this.dataSource, async () => {
      const [{ foreign_keys: enforcement }] = (await this.dataSource.query('PRAGMA foreign_keys')) as Array<{ foreign_keys: number }>;
      await this.dataSource.query('PRAGMA foreign_keys=OFF');
      try {
        await runSerializedTransaction(this.dataSource, async (manager) => {
          const schema = (await manager.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'agent_entity'")) as Array<{ sql: string }>;
          if (!schema[0]?.sql) throw new Error('agent_entity schema is unavailable');
          const definitions = (await manager.query(
            "SELECT sql FROM sqlite_master WHERE tbl_name = 'agent_entity' AND type IN ('index', 'trigger') AND sql IS NOT NULL",
          )) as Array<{ sql: string }>;
          const retained = columns.map(({ name }) => name).filter((name) => !(REMOVED_AGENT_TOPOLOGY_COLUMNS as readonly string[]).includes(name));
          const quoted = retained.map((name) => `"${name.replaceAll('"', '""')}"`).join(', ');
          const temporaryTable = 'agent_entity_without_topology';
          await manager.query(`DROP TABLE IF EXISTS "${temporaryTable}"`);
          await manager.query(rebuildCreateTableSql(schema[0].sql, temporaryTable));
          await manager.query(`INSERT INTO "${temporaryTable}" (${quoted}) SELECT ${quoted} FROM "agent_entity"`);
          await manager.query('DROP TABLE "agent_entity"');
          await manager.query(`ALTER TABLE "${temporaryTable}" RENAME TO "agent_entity"`);
          for (const { sql } of definitions) await manager.query(sql);
          const violations = (await manager.query('PRAGMA foreign_key_check')) as unknown[];
          if (violations.length) throw new Error(`Agent topology removal failed foreign_key_check (${violations.length} violations)`);
          await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
            AGENT_TOPOLOGY_REMOVAL_MIGRATION_ID,
            JSON.stringify({ removedColumns: removedColumns.map(({ name }) => name).sort(), provenance: AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID }),
          ]);
        });
      } finally {
        await this.dataSource.query(`PRAGMA foreign_keys=${enforcement ? 'ON' : 'OFF'}`);
      }
    });
  }
}
