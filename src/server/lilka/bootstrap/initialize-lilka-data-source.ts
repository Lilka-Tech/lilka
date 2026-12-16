import { DataSource, type DataSourceOptions, Table } from 'typeorm';
import type { ColumnMetadata } from 'typeorm/metadata/ColumnMetadata';
import { admissionJournalFor } from '@/server/lilka/messages/domain/services/admission-journal';
import { migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { installSkillStartupObservability, withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';

export async function initializeLilkaDataSource(options?: DataSourceOptions): Promise<DataSource> {
  if (!options) throw new Error('Lilka database options are required');
  const dataSource = new DataSource(options);
  installSkillStartupObservability(dataSource);
  await withSkillStartupPhase(dataSource, 'database-initialize', () => dataSource.initialize());
  try {
    await withSkillStartupPhase(dataSource, 'database-startup', async () => {
      await ensureAdditiveSqliteSchema(dataSource);
      await migrateDiagnosticStorageBudget(dataSource);
      await admissionJournalFor(dataSource)?.initialize();
    });
    return dataSource;
  } catch (error) {
    await dataSource.destroy();
    throw error;
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function formatSqliteDefault(column: ColumnMetadata): string | null {
  const raw = column.default;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'function') return null;
  if (typeof raw === 'boolean') return raw ? '1' : '0';
  if (typeof raw === 'number') return String(raw);
  if (typeof raw === 'string') return `'${raw.replaceAll("'", "''")}'`;
  return null;
}

function fallbackSqliteDefault(column: ColumnMetadata): string {
  const type = String(column.type).toLowerCase();
  if (type === 'boolean' || type === 'integer' || type === 'int' || type === 'bigint' || type === 'real' || type === 'float' || type === 'double') {
    return '0';
  }
  return "''";
}

function buildAddColumnSql(dataSource: DataSource, tableName: string, column: ColumnMetadata): string {
  const colType = dataSource.driver.normalizeType(column) || 'text';
  const explicitDefault = formatSqliteDefault(column);
  const parts = [`ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${quoteIdentifier(column.databaseName)} ${colType}`];
  if (explicitDefault !== null) {
    parts.push(column.isNullable ? `DEFAULT (${explicitDefault})` : `NOT NULL DEFAULT (${explicitDefault})`);
  } else if (!column.isNullable) {
    parts.push(`NOT NULL DEFAULT (${fallbackSqliteDefault(column)})`);
  }
  return parts.join(' ');
}

/**
 * Non-destructively reconciles an existing SQLite database against registered TypeORM entities:
 * - creates any missing entity tables
 * - adds any missing columns via `ALTER TABLE ... ADD COLUMN`
 *
 * Unlike TypeORM's full `synchronize: true` on an existing DB, this never drops or recreates
 * existing tables, keeping SQLite triggers (`skill_package_insert`, diagnostic budgets) safe.
 */
async function ensureAdditiveSqliteSchema(dataSource: DataSource): Promise<void> {
  if (dataSource.options.type !== 'sqlite') return;
  const queryRunner = dataSource.createQueryRunner();
  try {
    for (const metadata of dataSource.entityMetadatas) {
      if (metadata.tableType !== 'regular') continue;
      const tableName = metadata.tableName;
      const existing = (await queryRunner.query(`PRAGMA table_info(${quoteIdentifier(tableName)})`).catch(() => [])) as Array<{ name?: string }>;
      if (existing.length === 0) {
        const table = Table.create(metadata, dataSource.driver);
        await queryRunner.createTable(table, true, false, true);
        continue;
      }
      const existingNames = new Set(existing.map((col) => col.name).filter((name): name is string => Boolean(name)));
      for (const column of metadata.columns) {
        if (existingNames.has(column.databaseName)) continue;
        await queryRunner.query(buildAddColumnSql(dataSource, tableName, column));
        existingNames.add(column.databaseName);
      }
    }
  } finally {
    await queryRunner.release();
  }
}
