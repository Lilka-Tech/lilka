import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class CustomToolsMigrationSeed implements OnModuleInit {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    const table = await this.dataSource.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='tools'`);
    if (!table.length) return;
    const columns = (await this.dataSource.query(`PRAGMA table_info('tools')`)) as Array<{ name: string }>;
    const names = new Set(columns.map((column) => column.name));
    const additions: Array<[string, string]> = [
      ['kind', `varchar NOT NULL DEFAULT 'builtin'`],
      ['projectId', 'varchar'],
      ['ref', 'varchar'],
      ['runtimeName', 'varchar'],
      ['displayName', 'varchar'],
      ['executor', 'text'],
      ['outputSchema', 'text'],
      ['permissionManifest', 'text'],
      ['compatibility', 'text'],
      ['version', 'varchar'],
      ['digest', 'varchar'],
      ['status', `varchar NOT NULL DEFAULT 'ready'`],
      ['origin', 'text'],
      ['packRef', 'varchar'],
    ];
    await runSerializedTransaction(this.dataSource, async (manager) => {
      for (const [name, declaration] of additions) {
        if (!names.has(name)) await manager.query(`ALTER TABLE tools ADD COLUMN "${name}" ${declaration}`);
      }
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_pack (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, ref varchar NOT NULL, name varchar NOT NULL, description text NOT NULL, version varchar NOT NULL, digest varchar NOT NULL, artifact text, status varchar NOT NULL DEFAULT 'ready', origin text, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, ref))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_revision (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, toolRef varchar NOT NULL, version varchar NOT NULL, digest varchar NOT NULL, artifact text NOT NULL, createdAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, toolRef, version, digest))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_secret (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, toolRef varchar NOT NULL, name varchar NOT NULL, encryptedValue text NOT NULL, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, toolRef, name))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_mcp_binding (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, toolRef varchar NOT NULL, requirementRef varchar NOT NULL, mcpId varchar NOT NULL, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, toolRef, requirementRef))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_approval (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, toolRef varchar NOT NULL, version varchar NOT NULL, digest varchar NOT NULL, permissions text NOT NULL, approvedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, toolRef, version, digest))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS custom_tool_execution_trace (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, toolRef varchar NOT NULL, version varchar NOT NULL, digest varchar NOT NULL, executor varchar NOT NULL, enforcement varchar NOT NULL, source varchar NOT NULL DEFAULT 'agent', actor varchar, status varchar NOT NULL, durationMs integer NOT NULL, attempt integer NOT NULL DEFAULT 1, nodeId varchar, error text, resultSummary text, createdAt datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      const traceColumns = (await manager.query(`PRAGMA table_info('custom_tool_execution_trace')`)) as Array<{ name: string }>;
      const traceNames = new Set(traceColumns.map((column) => column.name));
      if (!traceNames.has('source')) await manager.query(`ALTER TABLE custom_tool_execution_trace ADD COLUMN source varchar NOT NULL DEFAULT 'agent'`);
      if (!traceNames.has('actor')) await manager.query(`ALTER TABLE custom_tool_execution_trace ADD COLUMN actor varchar`);
      await manager.query(
        `CREATE INDEX IF NOT EXISTS IDX_custom_tool_execution_trace_project_tool ON custom_tool_execution_trace(projectId, toolRef, createdAt)`,
      );
    });
    await this.removeLegacyGlobalNameConstraint();
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(`CREATE UNIQUE INDEX IF NOT EXISTS IDX_tools_project_runtime_name ON tools(projectId, runtimeName) WHERE projectId IS NOT NULL`);
      await manager.query(`CREATE UNIQUE INDEX IF NOT EXISTS IDX_tools_project_ref ON tools(projectId, ref) WHERE projectId IS NOT NULL`);
    });
  }

  private async removeLegacyGlobalNameConstraint(): Promise<void> {
    const rows = (await this.dataSource.query(`SELECT sql FROM sqlite_master WHERE type='table' AND name='tools'`)) as Array<{ sql: string }>;
    const sql = rows[0]?.sql;
    if (!sql || (!/UNIQUE\s*\(\s*["']?name["']?\s*\)/i.test(sql) && !/["']?name["']?\s+[^,)]+?\s+UNIQUE\b/i.test(sql))) return;
    const columns = (await this.dataSource.query(`PRAGMA table_info('tools')`)) as Array<{ name: string }>;
    const names = columns.map((column) => `"${column.name.replaceAll('"', '""')}"`).join(', ');
    const rebuilt = sql
      .replace(/CREATE TABLE(?: IF NOT EXISTS)?\s+["']?tools["']?/i, 'CREATE TABLE "tools_rebuilt"')
      .replace(/,\s*CONSTRAINT\s+["'][^"']+["']\s+UNIQUE\s*\(\s*["']?name["']?\s*\)/i, '')
      .replace(/,\s*UNIQUE\s*\(\s*["']?name["']?\s*\)/i, '')
      .replace(/(["']?name["']?\s+[^,)]+?)\s+UNIQUE\b/i, '$1');
    await this.dataSource.query('PRAGMA foreign_keys=OFF');
    try {
      await this.dataSource.query('BEGIN IMMEDIATE');
      await this.dataSource.query(rebuilt);
      await this.dataSource.query(`INSERT INTO "tools_rebuilt" (${names}) SELECT ${names} FROM "tools"`);
      await this.dataSource.query(`DROP TABLE "tools"`);
      await this.dataSource.query(`ALTER TABLE "tools_rebuilt" RENAME TO "tools"`);
      await this.dataSource.query('COMMIT');
    } catch (error) {
      await this.dataSource.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      await this.dataSource.query('PRAGMA foreign_keys=ON');
    }
  }
}
